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
const { createAdminEventService } = require('../../services/admin-events');
const { createUserService } = require('../../services/user-service');
const {
  createUserPreferences,
} = require('../../services/user-preferences-service');
const { createAggregateList } = require('../../services/aggregate-list');
const {
  createAdminBootstrapService,
} = require('../../services/admin-bootstrap-service');
const {
  createRecommendationService,
} = require('../../services/recommendation-service');
const { listWrites } = require('./list-variants');
const { catalogVariants } = require('./catalog-variants');

const noop = () => {};
const logger = { info: noop, debug: noop, warn: noop, error: noop };

function captureDb(record, respond = () => []) {
  async function query(statement, params, options) {
    record(statement, params, options);
    const rows = respond(statement.text ?? statement, params);
    return { rows, rowCount: rows.length };
  }
  return { raw: query, withTransaction: (fn) => fn({ query }) };
}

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

async function accountVariants(db) {
  await createUserPreferences({ db, logger }).savePreferences('user', {});
  const users = createUserService({ db, logger });
  for (const setting of [
    'accentColor',
    'timeFormat',
    'dateFormat',
    'musicService',
    'columnVisibility',
  ])
    await users.updateSetting('user', setting, 'example');
  for (const field of ['username', 'email'])
    await users.updateUniqueField('user', field, 'example');
  for (const admin of [true, false]) await users.setAdminRole('user', admin);
  for (const provider of ['spotifyAuth', 'tidalAuth'])
    await saveRefreshedToken(db, 'user', provider, {}, '');
  for (const chatId of [null, 1]) await findLinkedAdmin(db, 1, chatId);
  const aggregate = createAggregateList({ db, logger });
  await aggregate.get(2026);
  await aggregate.getMeta(2026);
  await createAdminBootstrapService({ db }).getAggregateStatuses([2026]);
  const recommendations = createRecommendationService({ db, logger });
  for (const ids of [['a'], ['a', 'b', 'c']]) {
    await aggregate.setContributors(2026, ids, 'admin');
    await recommendations.setAccess(2026, ids, 'admin');
  }
}

async function eventVariants(db) {
  const events = createAdminEventService({ db, logger });
  for (const type of [null, 'account_approval']) {
    for (const priority of [null, 'urgent'])
      await events.getPendingEvents({ type, priority });
    await events.getEventHistory({ type });
  }
  await events.getEventById(1);
  await events.getEventById(1, { query: db.raw }, { forUpdate: true });
}

// Run production builders against fake clients. The resulting SQL is prepared
// separately on PostgreSQL; no example writes are executed.
async function queryVariants(record) {
  const database = (respond) => captureDb(record, respond);
  const db = database();
  const client = { query: db.raw };
  await albumVariants(db.raw);
  await listVariants(db.raw);
  await listWrites(database, logger);
  await accountVariants(db);
  await eventVariants(
    database((sql) => (sql.includes('COUNT(*)') ? [{ count: '0' }] : []))
  );
  await catalogVariants(database, logger);
  for (const year of [null, 2026])
    await findOrInsertAutoGroup(client, 'group', 'user', year);
  for (const exclude of [null, 'list'])
    await checkDuplicateListName(client, Error, 'user', 'name', 1, exclude);
}

module.exports = { queryVariants };
