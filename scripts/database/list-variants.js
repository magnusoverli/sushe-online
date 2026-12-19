const crypto = require('node:crypto');
const { createGroupService } = require('../../services/group-service');
const { createListService } = require('../../services/list-service');
const {
  createListItemOperations,
} = require('../../services/list/item-operations');
const { albumBatchKey } = require('../../utils/album-batch-key');

function listRows(sql) {
  if (sql.includes('FROM lists l'))
    return [{ id: 1, _id: 'list', name: 'List', year: null, group_id: 1 }];
  if (sql.includes('FROM list_groups WHERE _id'))
    return [{ id: 1, year: null }];
  if (sql.includes('AS next_order')) return [{ next_order: 1 }];
  if (sql.includes('UPDATE list_items')) return [{ _id: 'item' }];
  if (sql.includes('SELECT revision FROM lists')) return [{ revision: '2' }];
  return [];
}

async function listWrites(database, logger) {
  const db = database(listRows);
  const client = { query: db.raw };
  const album = { album_id: 'album', artist: 'Artist', album: 'Title' };
  const noop = () => {};
  const helpers = {
    upsertAlbumRecord: noop,
    batchUpsertAlbumRecords: () =>
      new Map([[albumBatchKey(album), { albumId: album.album_id }]]),
    deleteGroupIfEmptyAutoGroup: noop,
    findOrCreateYearGroup: () => ({ groupInternalId: 2, year: 2026 }),
    findOrCreateUncategorizedGroup: noop,
  };
  const items = createListItemOperations({ db, crypto, logger, ...helpers });
  for (const existing of [undefined, []])
    await items.insertListItems(client, 'list', [album], new Date(), existing);
  const groups = createGroupService({ db, logger });
  for (const updates of [
    { name: 'A' },
    { sortOrder: 1 },
    { name: 'B', sortOrder: 2 },
  ])
    await groups.updateGroup('user', 'group', updates);
  const lists = createListService({
    db,
    crypto,
    logger,
    helpers,
    getPointsForPosition: noop,
    validateYear: (value) => ({ valid: true, value }),
  });
  await lists.findListById('list', 'user');
  await lists.findListById('list', 'user', client);
  for (const updates of [
    { name: 'A' },
    { year: 2026 },
    { name: 'B', year: 2026 },
  ])
    await lists.updateListMetadata('list', 'user', updates);
  for (const patch of [
    { comments: 'a' },
    { comments_2: 'b' },
    { comments: 'a', comments_2: 'b' },
  ])
    await lists.updateItemComments('list', 'user', 'album', patch);
}

module.exports = { listWrites };
