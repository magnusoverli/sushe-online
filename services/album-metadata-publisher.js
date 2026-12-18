const { coverImageUrl } = require('./list/item-mapper');
const { invalidateViews } = require('./view-invalidation');

function buildCurrentPatch(row, requestedPatch) {
  const currentValues = {};
  for (const field of [
    'album',
    'artist',
    'country',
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

function notifyRecipient(broadcast, row, albumId, change) {
  if (Object.hasOwn(change, 'taxonomyUpdatedAt')) {
    broadcast?.albumTaxonomyUpdated?.(
      row.user_id,
      albumId,
      row.taxonomy_updated_at ?? change.taxonomyUpdatedAt
    );
  }
  if (!Object.keys(change.patch).length) return;
  const currentPatch = buildCurrentPatch(row, change.patch);
  if (row.metadata_version == null) {
    broadcast?.albumMetadataUpdated?.(row.user_id, albumId, currentPatch);
  } else {
    broadcast?.albumMetadataUpdated?.(
      row.user_id,
      albumId,
      currentPatch,
      row.metadata_version
    );
  }
}

async function publishAlbumMetadataBatch({
  db,
  responseCache,
  broadcast,
  logger,
  changes,
  operation,
}) {
  if (!changes.size) return 0;
  const ids = [...changes.keys()];
  const predicate = ids.length === 1 ? '= $1' : '= ANY($1::text[])';
  const fields = new Set(
    [...changes.values()].flatMap(({ patch }) => Object.keys(patch))
  );

  try {
    const result = await db.raw(
      `WITH album_snapshot AS MATERIALIZED (
         SELECT a.album_id,
                a.artist,
                a.album,
                 a.country,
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
       SELECT affected_users.user_id, versioned_snapshot.*
       FROM affected_users
       JOIN versioned_snapshot USING(album_id)`,
      ids.length === 1 ? ids : [ids],
      {
        retryable: true,
      }
    );

    invalidateViews(responseCache, {
      users: new Set(result.rows.map((r) => r.user_id)),
      shared: true,
    });
    for (const row of result.rows) {
      const albumId = row.album_id ?? ids[0];
      const change = changes.get(albumId);
      if (change) notifyRecipient(broadcast, row, albumId, change);
    }
    broadcast?.sharedViewsUpdated?.();
    return result.rows.length;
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
