const { TransactionAbort } = require('../db/transaction');
const { buildPartialUpdate } = require('../utils/query-builder');
const {
  projectManualOverrides,
  normalizeManualOverrides,
} = require('./album-taxonomy-service');
const { publishAlbumMetadataBatch } = require('./album-metadata-publisher');

const MAX_BATCH_SIZE = 50;
const TEXT_FIELDS = [
  'artist',
  'album',
  'release_date',
  'country',
  'summary',
  'summary_source',
];
const GENRES = ['genre_1', 'genre_2'];

function readOverrides(update) {
  try {
    const normalized = normalizeManualOverrides(update);
    return Object.keys(normalized).length ? normalized : null;
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError)
      throw new TransactionAbort(400, { error: 'Invalid genre values' });
    throw error;
  }
}

function prepareUpdates(
  updates,
  { validateOptionalTextField, normalizeOptionalText, normalizeCountryValue }
) {
  if (!Array.isArray(updates) || !updates.length)
    throw new TransactionAbort(400, { error: 'Updates array is required' });
  if (updates.length > MAX_BATCH_SIZE)
    throw new TransactionAbort(400, {
      error: `Maximum ${MAX_BATCH_SIZE} updates per batch`,
    });
  const entries = new Map();
  for (const update of updates) {
    const id = update?.albumId;
    if (!id) continue;
    if (typeof id !== 'string' || !id.trim())
      throw new TransactionAbort(400, { error: 'Invalid album ID' });
    const entry = entries.get(id) || { patch: {}, overrides: [], count: 0 };
    let changed = false;
    for (const field of TEXT_FIELDS) {
      if (update[field] === undefined) continue;
      validateOptionalTextField(update[field], `Invalid ${field} value`);
      const summary = field === 'summary' || field === 'summary_source';
      if (summary && !update[field]) continue; // Same COALESCE semantics as PUT /summary.
      const value = summary
        ? update[field]
        : field === 'country'
          ? normalizeCountryValue(update[field])
          : normalizeOptionalText(update[field]);
      if ((field === 'artist' || field === 'album') && !value)
        throw new TransactionAbort(400, { error: `${field} is required` });
      entry.patch[field] = value;
      changed = true;
    }
    const overrides = readOverrides(update);
    if (overrides) entry.overrides.push(overrides);
    if (changed || overrides) {
      entry.count++;
      entries.set(id, entry);
    }
  }
  return entries;
}

async function writeBatch(client, entries, userId) {
  let ids = [...entries.keys()];
  const hasGenres = [...entries.values()].some(
    (entry) => entry.overrides.length
  );
  if (ids.length === 1 && !hasGenres) {
    const fields = Object.entries(entries.get(ids[0]).patch).map(
      ([column, value]) => ({ column, value })
    );
    const update = buildPartialUpdate('albums', 'album_id', ids[0], fields);
    return client.query(`${update.query} RETURNING album_id`, update.values);
  }
  const values = new Map(ids.map((id) => [id, { ...entries.get(id).patch }]));
  if (hasGenres) {
    const locked = await client.query(
      `SELECT album_id,album_taxonomy,genre_1,genre_2 FROM albums
       WHERE album_id=ANY($1::text[]) ORDER BY album_id FOR UPDATE`,
      [ids]
    );
    // Never update an album inserted between the lock read and the write.
    ids = locked.rows.map((row) => row.album_id);
    if (!ids.length) return { rows: [] };
    for (const row of locked.rows) {
      let current = row;
      for (const overrides of entries.get(row.album_id).overrides) {
        current = projectManualOverrides(
          current,
          overrides,
          userId == null ? null : String(userId)
        );
      }
      if (current !== row) Object.assign(values.get(row.album_id), current);
    }
  }
  // Presence tests distinguish an explicit null from an omitted column.
  const columns = [...TEXT_FIELDS, ...GENRES].filter((field) =>
    [...values.values()].some((v) => Object.hasOwn(v, field))
  );
  const assignments = columns.map(
    (field) =>
      `${field}=CASE WHEN t.patch ? '${field}' THEN t.patch->>'${field}' ELSE a.${field} END`
  );
  if (hasGenres)
    assignments.push(
      `album_taxonomy=COALESCE(t.patch->'album_taxonomy',a.album_taxonomy)`,
      `taxonomy_updated_at=CASE WHEN t.patch ? 'album_taxonomy' THEN NOW() ELSE a.taxonomy_updated_at END`
    );
  return client.query(
    `WITH locked AS MATERIALIZED (
       SELECT album_id FROM albums WHERE album_id=ANY($1::text[]) ORDER BY album_id FOR UPDATE
     )
     UPDATE albums a SET ${assignments.join(', ')},updated_at=NOW()
     FROM UNNEST($1::text[],$2::jsonb[]) AS t(id,patch)
     ${hasGenres ? '' : 'JOIN locked ON locked.album_id=t.id'}
     WHERE a.album_id=t.id
     RETURNING a.album_id,a.taxonomy_updated_at`,
    [ids, ids.map((id) => JSON.stringify(values.get(id)))]
  );
}

function createBatchUpdate(deps) {
  const { db, logger } = deps;
  return async function batchUpdate(
    updates,
    userId,
    { includeIds = false } = {}
  ) {
    const entries = prepareUpdates(updates, deps);
    if (!entries.size) return includeIds ? { updated: 0, updatedIds: [] } : 0;
    const { rows } = await db.withTransaction((client) =>
      writeBatch(client, entries, userId)
    );
    const changes = new Map();
    let successCount = 0;
    for (const row of rows) {
      const { patch, count, overrides } = entries.get(row.album_id);
      successCount += count;
      changes.set(row.album_id, {
        patch,
        ...(overrides.length && { taxonomyUpdatedAt: row.taxonomy_updated_at }),
      });
    }
    await publishAlbumMetadataBatch({
      ...deps,
      changes,
      operation: 'album-service-batch',
    });
    logger.info('Batch album update completed', {
      userId,
      requestedCount: updates.length,
      successCount,
    });
    return includeIds
      ? { updated: successCount, updatedIds: [...changes.keys()] }
      : successCount;
  };
}

module.exports = { createBatchUpdate };
