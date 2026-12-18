const { test, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const { responseCache: cache } = require('../middleware/response-cache');
const {
  createListMutationPublisher,
} = require('../services/list/mutation-publisher');
const { createMockLogger } = require('./helpers');

after(() => cache.shutdown());

test('list import publishes taxonomy once per affected owner and album after commit', async () => {
  const {
    withListTransaction,
    registerListMutationPublisher,
    recordChangedAlbum,
  } = require('../services/list/transaction');
  const events = [];
  const db = {
    withTransaction: async (fn) => {
      const result = await fn({ query: async () => ({ rows: [] }) });
      events.push('commit');
      return result;
    },
    raw: mock.fn(async () => ({
      rows: [
        { user_id: 'one', album_id: 'a' },
        { user_id: 'two', album_id: 'a' },
        { user_id: 'two', album_id: 'b' },
      ],
    })),
  };
  registerListMutationPublisher(
    db,
    createListMutationPublisher({
      db,
      responseCache: cache,
      getBroadcast: () => ({
        albumTaxonomyUpdated: (...args) => events.push(args),
        sharedViewsUpdated: () => events.push('shared'),
        libraryUpdated: () => {},
      }),
      logger: createMockLogger(),
    })
  );
  await withListTransaction(db, 'one', async (client) => {
    recordChangedAlbum(client, 'a', '1');
    recordChangedAlbum(client, 'a', '2');
    recordChangedAlbum(client, 'b', '3');
  });
  assert.equal(db.raw.mock.callCount(), 1);
  assert.deepEqual(events, [
    'commit',
    ['one', 'a', '2'],
    ['two', 'a', '2'],
    ['two', 'b', '3'],
    'shared',
  ]);
});

test('private edits evict the exact owner and list variants once and block stale fills', async () => {
  const owner = 'owner';
  const shared = mock.fn();
  const publish = createListMutationPublisher({
    responseCache: cache,
    logger: createMockLogger(),
    getBroadcast: () => ({
      listUpdated: mock.fn(),
      sharedViewsUpdated: shared,
    }),
    triggerAggregateListRecompute: mock.fn(),
  });
  const evict = [
    'lists',
    'lists?full=true',
    'lists/a?profile=details',
    'lists/%61?profile=core',
    'lists/a?export=true',
    'app-bootstrap',
  ];
  const keep = [
    'lists/aa',
    'lists/presence',
    'community/2026',
    'recommendations/2026',
    'groups',
  ];
  const key = (path, user = owner) => `GET:/api/${path}:${user}`;
  for (const user of [owner, 'owner-2'])
    for (const path of [...evict, ...keep]) cache.set(key(path, user), [1]);
  const invalidationVersion = cache.invalidationVersion;
  const change = (kind, years = []) =>
    publish({
      userId: owner,
      years,
      changes: [{ listId: 'a', kind, revision: '18' }],
    });
  await change('private');
  assert.equal(cache.invalidationVersion, invalidationVersion + 1);
  cache.set(key('lists'), [1], 10000, { invalidationVersion });
  for (const path of evict) assert.equal(cache.get(key(path)), null, path);
  for (const path of keep) assert.ok(cache.get(key(path)), path);
  for (const path of evict) assert.ok(cache.get(key(path, 'owner-2')), path);
  await change('membership');
  assert.equal(cache.get(key('lists/presence')), null);
  assert.equal(shared.mock.callCount(), 0);
  await change('order', [2026]);
  assert.equal(shared.mock.callCount(), 1);
  assert.equal(cache.get(key('community/2026', 'owner-2')), null);
  assert.ok(cache.get(key('app-bootstrap', 'owner-2')));
});

test('detail hydration checks the exact revision, item identity and order without replacing editable fields', async () => {
  const { mergeListDetails } =
    await import('../src/js/modules/app-list-load-helpers.js');
  const base = [
    { _id: 'one', album_id: 'a', comments: 'keep' },
    { _id: 'two', album_id: 'b' },
  ];
  const response = {
    revision: '9007199254740993',
    items: [base[1], { ...base[0], comments: 'ignored', summary: 'joined' }],
  };
  const merge = () => mergeListDetails(base, '9007199254740993', response);
  assert.equal(merge()[0].summary, 'joined');
  assert.equal(merge()[0].comments, 'keep');
  assert.equal(mergeListDetails(base, '9007199254740992', response), null);
  response.items[1].album_id = 'other';
  assert.equal(merge(), null);
  response.items[1] = base[1];
  assert.equal(merge(), null);
});

test('a revision mismatch falls back to full data without advancing past a new draft', async (t) => {
  const { createListSelection } =
    await import('../src/js/modules/list-selection.js');
  const { rememberListRevision, getListRevision } =
    await import('../src/js/modules/list-revisions.js');
  const { markListUnsaved } =
    await import('../src/js/modules/unsaved-lists.js');
  const { createAppApiClient } =
    await import('../src/js/modules/app-api-client.js');
  const id = 'draft-list';
  const draft = { draft: true };
  t.after(() => markListUnsaved(id, false, draft));
  rememberListRevision(id, '7');
  const urls = [];
  const { apiCall } = createAppApiClient({
    getRealtimeSyncModuleInstance: () => null,
    getCsrfToken: () => null,
    fetchImpl: async (url) => {
      urls.push(url);
      if (url.endsWith('profile=details'))
        return globalThis.Response.json({ revision: '8', items: [] });
      markListUnsaved(id, true, draft);
      return globalThis.Response.json([], {
        headers: { 'X-List-Revision': '8' },
      });
    },
  });
  const noop = () => {};
  let hydrate;
  const setListData = mock.fn();
  const { selectList } = createListSelection({
    getLastSelectedList: () => id,
    getCurrentListId: () => id,
    setCurrentListId: noop,
    setCurrentRecommendationsYear: noop,
    getRealtimeSyncModuleInstance: () => null,
    getLists: () => ({ [id]: { name: 'Draft' } }),
    updateListNavActiveState: noop,
    updateHeaderTitle: noop,
    getListData: () => [{ _id: 'item', album_id: 'a', comments: 'local' }],
    isListDataLoaded: () => true,
    getListDataProfile: () => 'core',
    schedulePostRenderTask: (task) => {
      hydrate = task;
    },
    apiCall,
    setListData,
    displayAlbums: noop,
    showToast: noop,
  });
  await selectList(id);
  hydrate();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(urls, [
    `/api/lists/${id}?profile=details`,
    `/api/lists/${id}`,
  ]);
  assert.equal(setListData.mock.callCount(), 0);
  assert.equal(getListRevision(id), '7');
});

test('import batches stay bounded and omit summaries for existing merge targets', async () => {
  const { replayImportedMetadata } =
    await import('../src/js/modules/import-export.js');
  const albums = Array.from({ length: 102 }, (_, i) => ({
    album_id: `id-${i}`,
    summary: `summary ${i}`,
  }));
  const calls = [];
  const result = await replayImportedMetadata(
    albums,
    albums,
    async (url, options) => {
      assert.equal(url, '/api/albums/batch-update');
      const { updates } = JSON.parse(options.body);
      calls.push(updates);
      return { updatedIds: updates.map((update) => update.albumId) };
    },
    console,
    albums.slice(1)
  );
  assert.equal(result.summariesImported, 101);
  assert.deepEqual(
    calls.map((batch) => batch.length),
    [50, 50, 1]
  );
  assert.equal(calls[0][0].albumId, 'id-1');
});
