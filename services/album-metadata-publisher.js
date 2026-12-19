const { coverImageUrl } = require('./list/item-mapper');
const { invalidateViews } = require('./view-invalidation');
const { taxonomySnapshot } = require('../utils/album-taxonomy');

function buildCurrentPatch(row, requestedPatch) {
  const currentValues = {};
  for (const field of [
    'album',
    'artist',
    'country',
    'genre_1',
    'genre_2',
    'release_date',
    'tracks',
    'summary',
    'summary_source',
    'cover_image_format',
    'cover_image_updated_at',
    'cover_thumbnail_format',
    'cover_thumbnail_updated_at',
  ]) {
    if (Object.hasOwn(row, field)) currentValues[field] = row[field];
  }

  if (Object.hasOwn(row, 'cover_image_updated_at')) {
    currentValues.cover_image_url = coverImageUrl(
      row.album_id,
      row.cover_image_updated_at
    );
  }
  if (
    Object.hasOwn(row, 'cover_thumbnail_updated_at') ||
    Object.hasOwn(row, 'cover_image_updated_at')
  ) {
    currentValues.cover_thumb_url = coverImageUrl(
      row.album_id,
      row.cover_thumbnail_updated_at || row.cover_image_updated_at,
      { size: 'thumb' }
    );
  }

  return Object.fromEntries(
    Object.entries(requestedPatch).map(([field, value]) => [
      field,
      Object.hasOwn(currentValues, field) ? currentValues[field] : value,
    ])
  );
}

async function publishAlbumMetadataUpdate(options) {
  const { albumId, patch } = options;
  if (!albumId || !patch || typeof patch !== 'object') return 0;
  return publishAlbumMetadataBatch({
    ...options,
    changes: new Map([[albumId, { patch }]]),
  });
}

function notifyOwners(broadcast, row, albumId, change) {
  if (Object.hasOwn(change, 'taxonomyUpdatedAt')) {
    const snapshot = Object.hasOwn(row, 'album_taxonomy')
      ? [{ ...taxonomySnapshot(row), metadataVersion: row.metadata_version }]
      : [];
    for (const userId of row.user_ids) {
      broadcast?.albumTaxonomyUpdated?.(
        userId,
        albumId,
        row.taxonomy_updated_at ?? change.taxonomyUpdatedAt,
        ...snapshot
      );
    }
  }
  if (!Object.keys(change.patch).length) return;
  const currentPatch = buildCurrentPatch(row, change.patch);
  const version = row.metadata_version == null ? [] : [row.metadata_version];
  for (const userId of row.user_ids) {
    broadcast?.albumMetadataUpdated?.(
      userId,
      albumId,
      currentPatch,
      ...version
    );
  }
}

async function readPublicationRows(db, ids, changes, committedTaxonomy) {
  const predicate = ids.length === 1 ? '= $1' : '= ANY($1::text[])';
  const inlineTaxonomy =
    ids.length === 1 && Object.hasOwn(changes.get(ids[0]), 'taxonomyUpdatedAt');
  const fields = new Set(
    [...changes.values()].flatMap(({ patch }) => Object.keys(patch))
  );

  // Manual edits allocate their version under the album write lock. Only
  // ownership still needs resolving after commit; avoid locking the row twice.
  if (
    inlineTaxonomy &&
    !fields.size &&
    committedTaxonomy?.metadata_version &&
    committedTaxonomy.album_id === ids[0]
  ) {
    const { rows } = await db.raw(
      `SELECT DISTINCT l.user_id FROM lists l
       JOIN list_items li ON li.list_id = l._id WHERE li.album_id = $1`,
      ids,
      { retryable: true }
    );
    return [{ ...committedTaxonomy, user_ids: rows.map((row) => row.user_id) }];
  }
  const result = await db.raw(
    `WITH album_snapshot AS MATERIALIZED (
         SELECT a.album_id,
                a.artist,
                a.album,
                a.country,
                ${inlineTaxonomy || fields.has('genre_1') || fields.has('genre_2') ? 'a.genre_1,a.genre_2,' : ''}
                ${inlineTaxonomy ? 'a.album_taxonomy,' : ''}
                a.release_date,
                ${fields.has('tracks') ? 'a.tracks,' : ''}
                ${fields.has('summary') || fields.has('summary_source') ? 'a.summary,a.summary_source,' : ''}
                a.taxonomy_updated_at,
                a.cover_image_format,
                a.cover_image_updated_at,
                a.cover_thumbnail_format,
                a.cover_thumbnail_updated_at
         FROM albums a
         WHERE a.album_id ${predicate}
         ORDER BY a.album_id
         FOR UPDATE
       ),
       versioned_snapshot AS MATERIALIZED (
         SELECT nextval('album_metadata_event_version_seq')::text AS metadata_version,
                album_snapshot.*
         FROM album_snapshot
       ),
       affected_users AS (
         SELECT DISTINCT l.user_id,li.album_id
         FROM lists l
         JOIN list_items li ON li.list_id = l._id
         WHERE li.album_id ${predicate}
       )
       SELECT recipients.user_ids, versioned_snapshot.*
       FROM (SELECT album_id, array_agg(user_id) AS user_ids
             FROM affected_users GROUP BY album_id) recipients
       JOIN versioned_snapshot USING(album_id)`,
    ids.length === 1 ? ids : [ids],
    { retryable: true }
  );
  return result.rows;
}

async function publishAlbumMetadataBatch({
  db,
  responseCache,
  broadcast,
  logger,
  changes,
  operation,
  committedTaxonomy,
}) {
  if (!changes.size) return 0;
  const ids = [...changes.keys()];
  try {
    const rows = await readPublicationRows(db, ids, changes, committedTaxonomy);
    // Keep one copy of large tracks and taxonomy documents per album.
    const recipients = rows.flatMap((r) => r.user_ids);
    invalidateViews(responseCache, {
      users: new Set(recipients),
      shared: true,
    });
    for (const row of rows) {
      const albumId = row.album_id ?? ids[0];
      const change = changes.get(albumId);
      if (change) notifyOwners(broadcast, row, albumId, change);
    }
    broadcast?.sharedViewsUpdated?.();
    return recipients.length;
  } catch (error) {
    responseCache?.clear?.();
    logger?.warn('Failed to publish album metadata update', {
      albumCount: ids.length,
      operation,
      error: error.message,
    });
    return 0;
  }
}

module.exports = { publishAlbumMetadataUpdate, publishAlbumMetadataBatch };
