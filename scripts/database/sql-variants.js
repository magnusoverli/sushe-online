const { createListFetchers } = require('../../services/list/fetchers');
const { createAlbumCanonical } = require('../../services/album-canonical');
const {
  checkDuplicateListName,
} = require('../../services/list/management/check-duplicate-list-name');
const {
  findOrInsertAutoGroup,
} = require('../../db/repositories/auto-list-groups');
const { saveRefreshedToken } = require('../../db/repositories/oauth-refresh');
const { findLinkedAdmin } = require('../../db/repositories/admin-event-actors');

async function albumVariants(capture) {
  // Model an unchanged conflict to exercise both the upsert and follow-up read.
  const client = {
    query: async (sql, params) => {
      await capture(sql, params);
      return {
        rows: sql.trimStart().startsWith('SELECT')
          ? [{ album_id: 'existing', ord: 1 }]
          : [],
      };
    },
  };
  const canonical = createAlbumCanonical({ db: { raw: capture } });
  const albums = [
    { artist: 'Example', album: 'Manual' },
    { artist: 'Example', album: 'Known', album_id: 'existing' },
  ];
  const now = new Date();
  for (const album of albums) {
    await canonical.upsertCanonical(album, now, client);
    await canonical.upsertCanonical(album, now, client, true);
  }
  await canonical.batchUpsertCanonical(albums, now, client);
}

async function listVariants(capture) {
  const noop = () => {};
  const fetchers = createListFetchers({
    db: { raw: capture },
    findListById: noop,
    getPointsForPosition: noop,
    fetchRecommendationMaps: noop,
  });
  for (const options of [
    { profile: 'ranks' },
    { profile: 'details' },
    { profile: 'core' },
    {},
    { isExport: true },
    { profile: 'core', itemIds: ['item'] },
    { itemIds: ['item'], client: { query: capture } },
  ])
    await fetchers.getListByIdWithItems('list', 'user', options);
}

// Run the production builders with a capture-only client, never sample writes.
async function queryVariants() {
  const calls = [];
  const capture = (file) => async (query, params, options) => {
    calls.push({
      file,
      line: `variant ${calls.length + 1}`,
      sql: query.text ?? query,
      count: params.length,
      statementName: query.name ?? options?.name,
    });
    return { rows: [] };
  };
  await albumVariants(capture('services/album-canonical.js'));
  await listVariants(capture('services/list/fetchers.js'));
  const group = { query: capture('db/repositories/auto-list-groups.js') };
  for (const year of [null, 2026])
    await findOrInsertAutoGroup(group, 'group', 'user', year);
  const names = {
    query: capture('services/list/management/check-duplicate-list-name.js'),
  };
  for (const exclude of [null, 'list'])
    await checkDuplicateListName(names, Error, 'user', 'name', 1, exclude);
  const oauth = { raw: capture('db/repositories/oauth-refresh.js') };
  for (const provider of ['spotifyAuth', 'tidalAuth'])
    await saveRefreshedToken(oauth, 'user', provider, {}, '');
  const actors = { raw: capture('db/repositories/admin-event-actors.js') };
  for (const chatId of [null, 1]) await findLinkedAdmin(actors, 1, chatId);
  return calls;
}

module.exports = { queryVariants };
