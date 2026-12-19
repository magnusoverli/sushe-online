const { ensureDb } = require('../../db/postgres');
const { albumBatchKey } = require('../../utils/album-batch-key');
const { recordChangedAlbum } = require('./transaction');

function toBackgroundItem({ album, upsertResult }) {
  return {
    album_id: upsertResult.albumId,
    artist: album.artist,
    album: album.album,
    needsCoverFetch: upsertResult.needsCoverFetch,
    needsTracksFetch: upsertResult.needsTracksFetch,
    needsSummaryFetch: upsertResult.needsSummaryFetch,
    wasInserted: upsertResult.wasInserted,
  };
}

function buildBatchInsertPayload(itemsToInsert, listId, timestamp) {
  const payload = {
    itemIds: [],
    listIds: [],
    albumIds: [],
    positions: [],
    comments: [],
    comments2: [],
    primaryTracks: [],
    secondaryTracks: [],
    disqualified: [],
    disqualificationReasons: [],
    createdAts: [],
    updatedAts: [],
  };

  for (const item of itemsToInsert) {
    payload.itemIds.push(item._id);
    payload.listIds.push(listId);
    payload.albumIds.push(item.album_id);
    payload.positions.push(item.position);
    payload.comments.push(item.comments);
    payload.comments2.push(item.comments_2);
    payload.primaryTracks.push(item.primary_track);
    payload.secondaryTracks.push(item.secondary_track);
    payload.disqualified.push(item.is_disqualified === true);
    payload.disqualificationReasons.push(
      item.is_disqualified === true &&
        typeof item.disqualification_reason === 'string'
        ? item.disqualification_reason.trim().slice(0, 1000) || null
        : null
    );
    payload.createdAts.push(timestamp);
    payload.updatedAts.push(timestamp);
  }

  return payload;
}

async function insertListItems(
  ctx,
  client,
  listId,
  albums,
  timestamp,
  existingItems
) {
  const result = {
    sourceObservationResults: [],
    warnings: [],
    backgroundItems: [],
    addedItems: [],
  };
  const validEntries = (albums || [])
    .map((album, index) => ({ album, index }))
    .filter(({ album }) => album);
  const validAlbums = validEntries.map(({ album }) => album);
  if (validAlbums.length === 0) {
    if (existingItems?.length)
      await client.query('DELETE FROM list_items WHERE list_id = $1', [listId]);
    return result;
  }

  const upsertResults = await ctx.batchUpsertAlbumRecords(
    validAlbums,
    timestamp,
    client
  );

  const canonicalEntries = validEntries.map(({ album, index }) => {
    const key = albumBatchKey(album);
    const upsertResult = upsertResults.get(key);
    if (!upsertResult) {
      throw new Error(
        `Album upsert result missing for ${album.artist || ''} / ${album.album || ''}`
      );
    }

    return { album, index, albumId: upsertResult.albumId, upsertResult };
  });

  await applySourceObservations(ctx, client, canonicalEntries, result);
  result.backgroundItems = canonicalEntries.map(toBackgroundItem);

  const existingIds = new Map(
    (existingItems || []).map((row) => [row.album_id, row._id])
  );
  const itemsToInsert = canonicalEntries.map(({ album, albumId }, index) => {
    return {
      // Reuse the client-provided id for existing items so a full-list save
      // (replaceListItems) keeps list-item _ids stable. Other features key on
      // _id (track picks); regenerating it orphaned them until a
      // page refresh. New items (no _id yet) still get a fresh id.
      _id:
        existingIds.get(albumId) ||
        album._id ||
        ctx.crypto.randomBytes(12).toString('hex'),
      album_id: albumId,
      position: index + 1,
      comments: album.comments || null,
      comments_2: album.comments_2 || null,
      primary_track: album.primary_track || null,
      secondary_track: album.secondary_track || null,
      is_disqualified: album.is_disqualified === true,
      disqualification_reason:
        album.is_disqualified === true
          ? album.disqualification_reason || null
          : null,
    };
  });

  if (existingItems) {
    const retained = new Set(itemsToInsert.map((item) => item.album_id));
    const obsolete = existingItems.filter(
      (item) => !retained.has(item.album_id)
    );
    if (obsolete.length)
      await client.query(
        'DELETE FROM list_items WHERE list_id = $1 AND _id = ANY($2::text[])',
        [listId, obsolete.map((item) => item._id)]
      );
  }
  await writeBatch(client, listId, itemsToInsert, timestamp, !!existingItems);

  ctx.logger?.debug('Inserted full list item batch', {
    listId,
    count: itemsToInsert.length,
  });
  result.addedItems = itemsToInsert.map((item, index) => ({
    _id: item._id,
    album_id: item.album_id,
    inputAlbumId: canonicalEntries[index].album.album_id,
  }));
  return result;
}

async function applySourceObservations(ctx, client, entries, result) {
  for (const entry of entries) {
    if (entry.upsertResult.metadataChanged || entry.album.cover_image) {
      entry.changed = true;
      recordChangedAlbum(client, entry.albumId);
    }
    if (
      !ctx.sourceObservationService ||
      entry.album.sourceObservation === undefined
    )
      continue;
    const applied = await ctx.sourceObservationService.apply(
      client,
      entry.albumId,
      entry.album.sourceObservation,
      { index: entry.index }
    );
    result.sourceObservationResults.push(applied.result);
    if (applied.result.status === 'applied') {
      entry.changed = true;
      recordChangedAlbum(
        client,
        entry.albumId,
        applied.result.taxonomyUpdatedAt
      );
    }
    result.warnings.push(...applied.warnings);
  }
}

async function processRemovals(client, listId, removed) {
  if (!removed || !Array.isArray(removed)) return 0;
  const validIds = removed.filter(Boolean);
  if (validIds.length === 0) return 0;

  const result = await client.query(
    'DELETE FROM list_items WHERE list_id = $1 AND album_id = ANY($2::text[])',
    [listId, validIds]
  );
  return result.rowCount;
}

function mapItemToInsertRecord(
  ctx,
  duplicateSet,
  upsertResult,
  item,
  nextPositionRef
) {
  if (!upsertResult) {
    ctx.logger?.warn('Album not found in upsert results', {
      artist: item.artist,
      album: item.album,
    });
    return { duplicate: null, insertRecord: null, addedItem: null };
  }

  if (duplicateSet.has(upsertResult.albumId)) {
    return {
      duplicate: {
        album_id: upsertResult.albumId,
        artist: item.artist || '',
        album: item.album || '',
      },
      insertRecord: null,
      addedItem: null,
    };
  }

  const itemId = ctx.crypto.randomBytes(12).toString('hex');
  const position =
    item.position !== undefined && item.position !== null
      ? item.position
      : nextPositionRef.value++;

  return {
    duplicate: null,
    insertRecord: {
      _id: itemId,
      album_id: upsertResult.albumId,
      position,
      comments: item.comments || null,
      comments_2: item.comments_2 || null,
      primary_track: item.primary_track || null,
      secondary_track: item.secondary_track || null,
      is_disqualified: item.is_disqualified === true,
      disqualification_reason:
        item.is_disqualified === true
          ? item.disqualification_reason || null
          : null,
    },
    addedItem: {
      inputAlbumId: item.album_id,
      album_id: upsertResult.albumId,
      _id: itemId,
      artist: item.artist,
      album: item.album,
    },
  };
}

async function processAdditions(ctx, client, list, added, timestamp) {
  const result = {
    addedItems: [],
    duplicateAlbums: [],
    changeCount: 0,
    sourceObservationResults: [],
    warnings: [],
    backgroundItems: [],
  };

  if (!added || !Array.isArray(added) || added.length === 0) {
    return result;
  }

  const validEntries = added
    .map((item, index) => ({ album: item, index }))
    .filter(({ album }) => album);
  const validItems = validEntries.map(({ album }) => album);
  if (validItems.length === 0) return result;
  const nextPositionRef = { value: 1 };
  if (validItems.some((item) => item.position == null)) {
    const maxPosResult = await client.query(
      'SELECT COALESCE(MAX(position), 0) as max_pos FROM list_items WHERE list_id = $1',
      [list._id]
    );
    nextPositionRef.value = maxPosResult.rows[0].max_pos + 1;
  }

  const upsertResults = await ctx.batchUpsertAlbumRecords(
    validItems,
    timestamp,
    client
  );
  const canonicalEntries = validEntries.map(({ album, index }) => {
    const upsertResult = upsertResults.get(albumBatchKey(album));
    return {
      album,
      index,
      albumId: upsertResult?.albumId,
      upsertResult,
      changed: false,
    };
  });
  await applySourceObservations(
    ctx,
    client,
    canonicalEntries.filter(({ albumId }) => albumId),
    result
  );
  const albumIds = canonicalEntries
    .map(({ albumId }) => albumId)
    .filter(Boolean);

  const duplicateCheck = await client.query(
    `SELECT album_id, _id FROM list_items
     WHERE list_id = $1 AND album_id = ANY($2::text[])`,
    [list._id, albumIds]
  );
  const duplicateSet = new Set(duplicateCheck.rows.map((row) => row.album_id));

  const itemsToInsert = [];
  for (const entry of canonicalEntries) {
    const { album: item, upsertResult } = entry;
    const mapped = mapItemToInsertRecord(
      ctx,
      duplicateSet,
      upsertResult,
      item,
      nextPositionRef
    );

    if (mapped.duplicate) result.duplicateAlbums.push(mapped.duplicate);
    if (mapped.insertRecord || entry.changed)
      result.backgroundItems.push(toBackgroundItem(entry));
    if (mapped.insertRecord) {
      itemsToInsert.push(mapped.insertRecord);
      duplicateSet.add(mapped.insertRecord.album_id);
    }
    if (mapped.addedItem) result.addedItems.push(mapped.addedItem);
  }

  if (itemsToInsert.length === 0) return result;

  await writeBatch(client, list._id, itemsToInsert, timestamp);
  result.changeCount = itemsToInsert.length;
  ctx.logger?.debug('Batch insert list items', {
    listId: list._id,
    count: itemsToInsert.length,
  });
  return result;
}

async function writeBatch(client, listId, items, timestamp, replace = false) {
  const payload = buildBatchInsertPayload(items, listId, timestamp);
  const columns = `_id, list_id, album_id, position, comments, comments_2, primary_track, secondary_track,
      is_disqualified, disqualification_reason, created_at, updated_at`;
  const source = `UNNEST(
      $1::text[], $2::text[], $3::text[], $4::int[], $5::text[], $6::text[],
      $7::text[], $8::text[], $9::boolean[], $10::text[], $11::timestamptz[], $12::timestamptz[]
    ) AS t(${columns})`;
  const fields = [
    'position',
    'comments',
    'comments_2',
    'primary_track',
    'secondary_track',
    'is_disqualified',
    'disqualification_reason',
  ];
  const tuple = (alias) =>
    fields.map((field) => `${alias}.${field}`).join(', ');
  const sql = replace
    ? `MERGE INTO list_items AS li USING ${source} ON li.list_id = t.list_id AND li.album_id = t.album_id
       WHEN MATCHED AND (${tuple('li')}) IS DISTINCT FROM (${tuple('t')})
         THEN UPDATE SET (${fields.join(', ')}, updated_at) = (${tuple('t')}, t.updated_at)
       WHEN NOT MATCHED THEN INSERT (${columns}) VALUES (${columns
         .split(',')
         .map((c) => `t.${c.trim()}`)
         .join(', ')})`
    : `INSERT INTO list_items (${columns}) SELECT * FROM ${source}`;
  await client.query(sql, [
    payload.itemIds,
    payload.listIds,
    payload.albumIds,
    payload.positions,
    payload.comments,
    payload.comments2,
    payload.primaryTracks,
    payload.secondaryTracks,
    payload.disqualified,
    payload.disqualificationReasons,
    payload.createdAts,
    payload.updatedAts,
  ]);
}

async function processPositionUpdates(client, listId, updated, timestamp) {
  if (!updated || !Array.isArray(updated)) return 0;
  const validItems = updated.filter((item) => item && item.album_id);
  if (
    validItems.some(
      (item) => !Number.isSafeInteger(item.position) || item.position < 1
    )
  ) {
    const { TransactionAbort } = require('../../db/transaction');
    throw new TransactionAbort(400, {
      error: 'Positions must be positive integers',
    });
  }
  if (validItems.length === 0) return 0;

  const albumIds = validItems.map((item) => item.album_id);
  const positions = validItems.map((item) => item.position);
  const result = await client.query(
    `UPDATE list_items SET position = t.position, updated_at = $1
     FROM UNNEST($2::text[], $3::int[]) AS t(album_id, position)
      WHERE list_items.list_id = $4 AND list_items.album_id = t.album_id
        AND list_items.position IS DISTINCT FROM t.position`,
    [timestamp, albumIds, positions, listId]
  );
  return result.rowCount;
}

function createListItemOperations(deps = {}) {
  const context = {
    db: ensureDb(deps.db, 'list/item-operations'),
    crypto: deps.crypto,
    upsertAlbumRecord: deps.upsertAlbumRecord,
    batchUpsertAlbumRecords: deps.batchUpsertAlbumRecords,
    logger: deps.logger,
    sourceObservationService: deps.sourceObservationService,
  };

  if (!context.crypto) throw new Error('crypto is required');
  if (typeof context.upsertAlbumRecord !== 'function') {
    throw new Error('upsertAlbumRecord is required');
  }
  if (typeof context.batchUpsertAlbumRecords !== 'function') {
    throw new Error('batchUpsertAlbumRecords is required');
  }

  return {
    insertListItems: (
      client,
      listId,
      albums,
      timestamp,
      existingItems = undefined
    ) =>
      insertListItems(
        context,
        client,
        listId,
        albums,
        timestamp,
        existingItems
      ),
    processRemovals,
    processAdditions: (client, list, added, timestamp) =>
      processAdditions(context, client, list, added, timestamp),
    processPositionUpdates,
  };
}

module.exports = {
  createListItemOperations,
};
