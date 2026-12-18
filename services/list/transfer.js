const { randomBytes } = require('node:crypto');
const { TransactionAbort } = require('../../db/transaction');
const {
  acquireYearLocks,
  validateMainListNotLocked,
} = require('../year-lock-service');
const {
  withListTransaction,
  recordAggregateYears,
  recordListContentChange,
} = require('./transaction');
const { checkRevision } = require('./revision');
const { validateAndCompactOrder } = require('./write/validate-order');

async function lockLists(client, userId, sourceId, request) {
  const { targetListId, mode, itemIds, sourceRevision, targetRevision } =
    request;
  if (
    !['move', 'copy'].includes(mode) ||
    typeof targetListId !== 'string' ||
    !targetListId ||
    sourceId === targetListId ||
    !Array.isArray(itemIds) ||
    !itemIds.length ||
    itemIds.some((id) => typeof id !== 'string' || !id) ||
    new Set(itemIds).size !== itemIds.length
  ) {
    throw new TransactionAbort(400, { error: 'Invalid transfer' });
  }
  const { rows } = await client.query(
    `SELECT l._id, l.revision, l.is_main, COALESCE(l.year,g.year) AS year
     FROM lists l LEFT JOIN list_groups g ON l.group_id=g.id
     WHERE l._id = ANY($1::text[]) AND l.user_id=$2 ORDER BY l._id FOR UPDATE OF l`,
    [[sourceId, targetListId], userId]
  );
  if (rows.length !== 2)
    throw new TransactionAbort(404, { error: 'List not found' });
  const source = rows.find((row) => row._id === sourceId);
  const target = rows.find((row) => row._id === targetListId);
  checkRevision(source, sourceRevision);
  // A cold destination is append-only. A loaded destination must still match.
  if (targetRevision !== undefined) checkRevision(target, targetRevision);
  const changed = mode === 'move' ? rows : [target];
  const mains = changed.filter((list) => list.is_main && list.year);
  if (mains.length)
    await acquireYearLocks(
      client,
      mains.map((list) => list.year)
    );
  for (const list of mains) {
    await validateMainListNotLocked(client, list.year, true, 'transfer albums');
  }
  return changed;
}

async function appendItems(client, sourceId, { targetListId, itemIds }) {
  const { rows } = await client.query(
    `SELECT li._id, li.album_id, a.artist, a.album, li.list_id, li.position
     FROM list_items li JOIN albums a ON a.album_id=li.album_id
     WHERE li.list_id=$1 OR (li.list_id=$2 AND li._id=ANY($3::text[]))`,
    [targetListId, sourceId, itemIds]
  );
  const sources = new Map(
    rows.filter((r) => r.list_id === sourceId).map((r) => [r._id, r])
  );
  if (sources.size !== itemIds.length)
    throw new TransactionAbort(409, {
      error: 'Source items changed; reload the list.',
    });
  const target = rows.filter((r) => r.list_id === targetListId);
  const key = (row) => `${row.artist}::${row.album}`.toLowerCase();
  const names = new Set(target.map(key));
  const ids = new Set(target.map((row) => row.album_id));
  const selected = itemIds.filter((id) => {
    const item = sources.get(id);
    return !ids.has(item.album_id) && !names.has(key(item));
  });
  const inserted = selected.map((sourceItemId) => ({
    sourceItemId,
    _id: randomBytes(12).toString('hex'),
    album_id: sources.get(sourceItemId).album_id,
  }));
  if (inserted.length) {
    const result = await client.query(
      `INSERT INTO list_items (_id,list_id,album_id,position,comments,comments_2,
        primary_track,secondary_track,is_disqualified,disqualification_reason,created_at,updated_at)
       SELECT t.id,$1,li.album_id,$2::int+t.ordinality,li.comments,li.comments_2,
         li.primary_track,li.secondary_track,li.is_disqualified,li.disqualification_reason,NOW(),NOW()
       FROM UNNEST($3::text[],$4::text[]) WITH ORDINALITY t(source_id,id,ordinality)
       JOIN list_items li ON li._id=t.source_id AND li.list_id=$5`,
      [
        targetListId,
        target.reduce((max, row) => Math.max(max, row.position), 0),
        selected,
        inserted.map((i) => i._id),
        sourceId,
      ]
    );
    if (result.rowCount !== selected.length)
      throw new TransactionAbort(409, { error: 'Transfer incomplete' });
  }
  return { inserted, targetCount: target.length + inserted.length };
}

function transferItems(db, userId, sourceId, request) {
  return withListTransaction(db, userId, async (client) => {
    const changed = await lockLists(client, userId, sourceId, request);
    const result = await appendItems(client, sourceId, request);
    if (!result.inserted.length) return { ...result, status: 'unchanged' };
    if (request.mode === 'move') {
      const removed = await client.query(
        'DELETE FROM list_items WHERE list_id=$1 AND _id=ANY($2::text[])',
        [sourceId, result.inserted.map((item) => item.sourceItemId)]
      );
      if (removed.rowCount !== result.inserted.length)
        throw new TransactionAbort(409, { error: 'Transfer incomplete' });
    }
    for (const list of changed) {
      await validateAndCompactOrder(client, list._id);
      if (list.is_main) recordAggregateYears(client, list.year);
    }
    const { rows } = await client.query(
      'SELECT _id,revision FROM lists WHERE _id=ANY($1::text[])',
      [changed.map((list) => list._id)]
    );
    for (const row of rows) recordListContentChange(client, row, 'membership');
    return {
      ...result,
      revisions: Object.fromEntries(
        rows.map((row) => [row._id, String(row.revision)])
      ),
    };
  });
}

module.exports = { transferItems };
