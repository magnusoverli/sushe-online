const { describe, it, beforeEach, mock } = require('node:test');
const assert = require('node:assert');

// Last selected list accessors backed by the fake window object.
const withLastSelected = (win) => ({
  win,
  getLastSelectedList: () => win.lastSelectedList,
  setLastSelectedList: (listId) => {
    win.lastSelectedList = listId;
  },
});

describe('app-list-operations module', () => {
  let createAppListOperations;

  beforeEach(async () => {
    const module = await import('../src/js/modules/app-list-operations.js');
    createAppListOperations = module.createAppListOperations;
  });

  it('refreshes groups and list metadata while preserving loaded list data', async () => {
    let lists = {
      'list-1': {
        _id: 'list-1',
        name: 'Old Name',
        year: 2022,
        isMain: false,
        count: 1,
        groupId: null,
        sortOrder: 0,
        _data: [{ album_id: 'a1' }],
        _dataProfile: 'core',
      },
      stale: {
        _id: 'stale',
        name: 'Deleted elsewhere',
        _data: [{ album_id: 'stale' }],
        _dataProfile: 'full',
      },
    };

    const apiCall = mock.fn(async (url) => {
      if (url === '/api/app-bootstrap?selectedListId=list-1') {
        return {
          lists: {
            'list-1': {
              name: 'Stored',
              year: 2024,
              isMain: false,
              count: 1,
              groupId: null,
              sortOrder: 1,
            },
          },
          groups: [],
          recommendationYears: [2024],
          selectedListId: 'list-1',
          selectedListItems: [{ album_id: 'a1' }],
          selectedListProfile: 'core',
        };
      }
      if (url === '/api/lists') {
        return {
          'list-1': {
            name: 'New Name',
            year: 2024,
            isMain: true,
            count: 2,
            groupId: 'g1',
            sortOrder: 3,
            updatedAt: 'u1',
          },
          'list-2': {
            name: 'Another List',
            year: null,
            isMain: false,
            count: 0,
            groupId: null,
            sortOrder: 0,
            updatedAt: 'u2',
            createdAt: 'c2',
          },
        };
      }
      if (url === '/api/groups') {
        return [{ _id: 'g1', name: 'Group' }];
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const updateGroupsFromServer = mock.fn();
    const updateListNav = mock.fn();

    const operations = createAppListOperations({
      apiCall,
      showToast: () => {},
      getLists: () => lists,
      setLists: (nextLists) => {
        lists = nextLists;
      },
      getListData: () => [],
      setListData: () => {},
      updateListMetadata: () => {},
      updateGroupsFromServer,
      getCurrentListId: () => null,
      selectList: () => {},
      updateListNav,
      setRecommendationYears: () => {},
      loadSnapshotFromStorage: () => null,
      getLastSavedSnapshots: () => new Map(),
      createListSnapshot: () => [],
      saveSnapshotToStorage: () => {},
      computeListDiff: () => null,
      logger: { error: () => {} },
    });

    await operations.refreshGroupsAndLists();

    assert.strictEqual(updateGroupsFromServer.mock.calls.length, 1);
    assert.strictEqual(updateListNav.mock.calls.length, 1);
    assert.deepStrictEqual(lists['list-1']._data, [{ album_id: 'a1' }]);
    assert.strictEqual(lists['list-1']._dataProfile, 'core');
    assert.strictEqual(lists['list-1'].name, 'New Name');
    assert.strictEqual(lists['list-2']._data, null);
    assert.strictEqual(Object.hasOwn(lists, 'stale'), false);
  });

  it('clears selection when metadata refresh removes the current list', async () => {
    const selected = [];
    const operations = createAppListOperations({
      apiCall: async (url) => (url === '/api/lists' ? {} : []),
      showToast() {},
      getLists: () => ({ removed: { _data: [] } }),
      setLists() {},
      setListData() {},
      updateListMetadata() {},
      updateGroupsFromServer() {},
      getCurrentListId: () => 'removed',
      selectList: async (listId) => selected.push(listId),
      updateListNav() {},
      setRecommendationYears() {},
      loadSnapshotFromStorage() {},
      getLastSavedSnapshots: () => new Map(),
      createListSnapshot() {},
      saveSnapshotToStorage() {},
      computeListDiff() {},
      logger: { error() {} },
    });

    await operations.refreshGroupsAndLists();

    assert.deepStrictEqual(selected, [null]);
  });

  it('loads lists metadata and auto-selects the stored list', async () => {
    let listsState = {};
    const snapshots = new Map();
    const selectList = mock.fn();
    const setListData = mock.fn();
    const setRecommendationYears = mock.fn();
    const updateGroupsFromServer = mock.fn();
    const updateListNav = mock.fn();
    const storage = {
      getItem: mock.fn(() => 'list-1'),
      setItem: mock.fn(),
    };

    const apiCall = mock.fn(async (url) => {
      if (url === '/api/app-bootstrap?selectedListId=list-1') {
        return {
          lists: {
            'list-1': {
              name: 'Stored',
              year: 2024,
              isMain: false,
              count: 1,
              groupId: null,
              sortOrder: 1,
            },
          },
          groups: [],
          recommendationYears: [2024],
          selectedListId: 'list-1',
          selectedListItems: [{ album_id: 'a1' }],
          selectedListProfile: 'core',
        };
      }
      if (url === '/api/lists') {
        return {
          'list-1': {
            name: 'Stored',
            year: 2024,
            isMain: false,
            count: 1,
            groupId: null,
            sortOrder: 1,
          },
        };
      }
      if (url === '/api/groups') {
        return [];
      }
      if (url === '/api/recommendations/years') {
        return { years: [2024] };
      }
      if (url === '/api/lists/list-1') {
        return [{ album_id: 'a1' }];
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const operations = createAppListOperations({
      apiCall,
      showToast: () => {},
      getLists: () => listsState,
      setLists: (nextLists) => {
        listsState = nextLists;
      },
      getListData: () => [],
      setListData,
      updateListMetadata: () => {},
      updateGroupsFromServer,
      getCurrentListId: () => null,
      selectList,
      updateListNav,
      setRecommendationYears,
      loadSnapshotFromStorage: (listId) =>
        listId === 'list-1' ? ['snapshot'] : null,
      getLastSavedSnapshots: () => snapshots,
      createListSnapshot: () => [],
      saveSnapshotToStorage: () => {},
      computeListDiff: () => null,
      storage,
      ...withLastSelected({ lastSelectedList: null }),
      logger: { warn: () => {}, error: () => {} },
    });

    await operations.loadLists();

    assert.strictEqual(setRecommendationYears.mock.calls.length, 1);
    assert.deepStrictEqual(setRecommendationYears.mock.calls[0].arguments, [
      [2024],
    ]);
    assert.strictEqual(updateGroupsFromServer.mock.calls.length, 1);
    assert.strictEqual(updateListNav.mock.calls.length, 1);
    assert.deepStrictEqual(updateListNav.mock.calls[0].arguments, ['list-1']);
    assert.strictEqual(setListData.mock.calls.length, 1);
    assert.deepStrictEqual(setListData.mock.calls[0].arguments, [
      'list-1',
      [{ album_id: 'a1' }],
      true,
      { profile: 'core' },
    ]);
    assert.strictEqual(selectList.mock.calls.length, 1);
    assert.deepStrictEqual(selectList.mock.calls[0].arguments, ['list-1']);
    assert.deepStrictEqual(snapshots.get('list-1'), ['snapshot']);
    assert.strictEqual(storage.setItem.mock.calls.length, 0);
  });

  it('prioritizes an album deep link and focuses the requested album', async () => {
    let listsState = {};
    const selectList = mock.fn();
    const focusAlbum = mock.fn();
    const apiCall = mock.fn(async (url) => {
      assert.strictEqual(url, '/api/app-bootstrap?selectedListId=main-list');
      return {
        lists: {
          'stored-list': { name: 'Stored', year: 2025 },
          'main-list': { name: 'Main', year: 2026, isMain: true },
        },
        groups: [],
        recommendationYears: [],
        selectedListId: 'main-list',
        selectedListItems: [{ album_id: 'album/1' }],
        selectedListProfile: 'core',
      };
    });
    const storage = {
      getItem: mock.fn(() => 'stored-list'),
      setItem: mock.fn(),
    };
    const operations = createAppListOperations({
      apiCall,
      showToast() {},
      getLists: () => listsState,
      setLists: (lists) => {
        listsState = lists;
      },
      setListData() {},
      updateListMetadata() {},
      updateGroupsFromServer() {},
      getCurrentListId: () => null,
      selectList,
      focusAlbum,
      updateListNav() {},
      setRecommendationYears() {},
      loadSnapshotFromStorage() {},
      getLastSavedSnapshots: () => new Map(),
      createListSnapshot() {},
      saveSnapshotToStorage() {},
      computeListDiff() {},
      storage,
      ...withLastSelected({
        lastSelectedList: 'stored-list',
        location: { search: '?listId=main-list&albumId=album%2F1' },
      }),
      logger: { warn() {}, error() {} },
    });

    await operations.loadLists();

    assert.strictEqual(selectList.mock.calls[0].arguments[0], 'main-list');
    assert.deepStrictEqual(focusAlbum.mock.calls[0].arguments, [
      'main-list',
      'album/1',
    ]);
    assert.deepStrictEqual(storage.setItem.mock.calls[0].arguments, [
      'lastSelectedList',
      'main-list',
    ]);
  });

  it('clears stale last-selected list references and never selects missing list data', async () => {
    let listsState = {};
    const setListData = mock.fn();
    const selectList = mock.fn();
    const setRecommendationYears = mock.fn();
    const updateGroupsFromServer = mock.fn();
    const updateListNav = mock.fn();
    const storage = {
      getItem: mock.fn(() => 'missing-list'),
      setItem: mock.fn(),
      removeItem: mock.fn(),
    };
    const win = { lastSelectedList: 'missing-list' };

    const apiCall = mock.fn(async (url) => {
      if (url === '/api/app-bootstrap?selectedListId=missing-list') {
        return {
          lists: {
            'list-1': {
              name: 'Existing List',
              year: 2024,
              isMain: false,
              count: 0,
              groupId: null,
              sortOrder: 0,
            },
          },
          groups: [],
          recommendationYears: [],
          selectedListId: null,
          selectedListItems: null,
          selectedListProfile: null,
        };
      }
      if (url === '/api/lists') {
        return {
          'list-1': {
            name: 'Existing List',
            year: 2024,
            isMain: false,
            count: 0,
            groupId: null,
            sortOrder: 0,
          },
        };
      }
      if (url === '/api/groups') {
        return [];
      }
      if (url === '/api/recommendations/years') {
        return { years: [] };
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const operations = createAppListOperations({
      apiCall,
      showToast: () => {},
      getLists: () => listsState,
      setLists: (nextLists) => {
        listsState = nextLists;
      },
      getListData: () => [],
      setListData,
      updateListMetadata: () => {},
      updateGroupsFromServer,
      getCurrentListId: () => null,
      selectList,
      updateListNav,
      setRecommendationYears,
      loadSnapshotFromStorage: () => null,
      getLastSavedSnapshots: () => new Map(),
      createListSnapshot: () => [],
      saveSnapshotToStorage: () => {},
      computeListDiff: () => null,
      storage,
      ...withLastSelected(win),
      logger: { warn: () => {}, error: () => {} },
    });

    await operations.loadLists();

    assert.strictEqual(apiCall.mock.calls.length, 1);
    assert.strictEqual(setRecommendationYears.mock.calls.length, 1);
    assert.strictEqual(updateGroupsFromServer.mock.calls.length, 1);
    assert.strictEqual(updateListNav.mock.calls.length, 1);
    assert.strictEqual(setListData.mock.calls.length, 0);
    assert.strictEqual(selectList.mock.calls.length, 0);
    assert.strictEqual(storage.removeItem.mock.calls.length, 1);
    assert.deepStrictEqual(storage.removeItem.mock.calls[0].arguments, [
      'lastSelectedList',
    ]);
    assert.strictEqual(win.lastSelectedList, null);
  });

  it('saves incrementally and clears pending state without a grace timer', async (t) => {
    const timer = t.mock.method(globalThis, 'setTimeout');
    const snapshots = new Map([['list-1', [{ album_id: 'old' }]]]);
    const setListData = mock.fn();
    const updateListMetadata = mock.fn();
    const saveSnapshotToStorage = mock.fn();

    const operations = createAppListOperations({
      apiCall: async () => ({
        addedItems: [{ album_id: 'a1', _id: 'new-item' }],
      }),
      showToast: () => {},
      getLists: () => ({ 'list-1': { name: 'My List' } }),
      setLists: () => {},
      getListData: () => [],
      setListData,
      updateListMetadata,
      updateGroupsFromServer: () => {},
      getCurrentListId: () => 'list-1',
      selectList: () => {},
      updateListNav: () => {},
      setRecommendationYears: () => {},
      loadSnapshotFromStorage: () => null,
      getLastSavedSnapshots: () => snapshots,
      createListSnapshot: () => ['new-snapshot'],
      saveSnapshotToStorage,
      computeListDiff: () => ({
        added: [{ album_id: 'a1' }],
        removed: [],
        updated: [],
        totalChanges: 1,
      }),
      ...withLastSelected({}),
      logger: { log: () => {} },
    });

    const data = [{ album_id: 'a1' }];
    const saved = operations.saveList('list-1', data, 2024);
    assert.strictEqual(operations.getListSaveState('list-1').pending, 1);
    await saved;

    assert.deepStrictEqual(operations.getListSaveState('list-1'), {
      pending: 0,
      version: 1,
      dirty: false,
    });
    assert.strictEqual(timer.mock.callCount(), 0);
    assert.strictEqual(setListData.mock.calls.length, 1);
    assert.strictEqual(saveSnapshotToStorage.mock.calls.length, 1);
    assert.strictEqual(updateListMetadata.mock.calls.length, 1);
    assert.deepStrictEqual(updateListMetadata.mock.calls[0].arguments, [
      'list-1',
      { year: 2024 },
    ]);
    assert.strictEqual(
      setListData.mock.calls[0].arguments[1][0]._id,
      'new-item'
    );
  });

  it('refreshes sidebar counts only when a save changes the album total', async () => {
    const snapshots = new Map([['list-1', [{ album_id: 'old' }]]]);
    const updateListNav = mock.fn();
    const operations = createAppListOperations({
      apiCall: async () => ({ addedItems: [] }),
      showToast: () => {},
      getLists: () => ({ 'list-1': { name: 'My List', count: 2 } }),
      setLists: () => {},
      setListData: () => {},
      updateListMetadata: () => {},
      updateGroupsFromServer: () => {},
      getCurrentListId: () => 'list-1',
      selectList: () => {},
      updateListNav,
      setRecommendationYears: () => {},
      loadSnapshotFromStorage: () => null,
      getLastSavedSnapshots: () => snapshots,
      createListSnapshot: (data) => data,
      saveSnapshotToStorage: () => {},
      computeListDiff: () => ({
        added: [{ album_id: 'new' }],
        removed: [],
        updated: [],
        totalChanges: 1,
      }),
      ...withLastSelected({}),
      logger: { log: () => {} },
    });

    await operations.saveList('list-1', [
      { album_id: 'old' },
      { album_id: 'new' },
    ]);

    assert.strictEqual(updateListNav.mock.calls.length, 1);

    await operations.saveList('list-1', [
      { album_id: 'old' },
      { album_id: 'new' },
    ]);

    assert.strictEqual(updateListNav.mock.calls.length, 1);
  });

  it('imports list data and related track picks/summaries', async () => {
    const listsState = {};
    const logger = { warn: mock.fn(), log: mock.fn() };

    const apiCall = mock.fn(async (url) => {
      if (url === '/api/lists') {
        return { _id: 'new-list' };
      }
      if (url === '/api/lists/new-list') {
        return [{ _id: 'item-1', album_id: 'album-1' }];
      }
      if (url === '/api/track-picks/item-1') {
        return { success: true };
      }
      if (url === '/api/albums/batch-update') {
        return { success: true, updatedIds: ['album-1'] };
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const operations = createAppListOperations({
      apiCall,
      showToast: () => {},
      getLists: () => listsState,
      setLists: () => {},
      getListData: () => [],
      setListData: () => {},
      updateListMetadata: () => {},
      updateGroupsFromServer: () => {},
      getCurrentListId: () => 'new-list',
      selectList: () => {},
      updateListNav: () => {},
      setRecommendationYears: () => {},
      loadSnapshotFromStorage: () => null,
      getLastSavedSnapshots: () => new Map(),
      createListSnapshot: () => [],
      saveSnapshotToStorage: () => {},
      computeListDiff: () => null,
      ...withLastSelected({}),
      logger,
    });

    const importedId = await operations.importList(
      'Imported List',
      [
        {
          album_id: 'album-1',
          primary_track: 'Track A',
          secondary_track: 'Track B',
          summary: 'Nice album',
          summary_source: 'editorial',
        },
      ],
      { year: 2025, group_id: 'group-1' }
    );

    assert.strictEqual(importedId, 'new-list');
    assert.strictEqual(listsState['new-list'].name, 'Imported List');
    assert.strictEqual(logger.log.mock.calls.length, 1);
    assert.strictEqual(apiCall.mock.calls.length, 3);
    const imported = JSON.parse(apiCall.mock.calls[0].arguments[1].body)
      .data[0];
    assert.strictEqual(imported.primary_track, 'Track A');
    assert.strictEqual(imported.secondary_track, 'Track B');
    assert.ok(
      apiCall.mock.calls.every(
        (call) => !call.arguments[0].startsWith('/api/track-picks/')
      )
    );
  });
});

describe('saveList with real state and diff computation', () => {
  let state;
  let operations;
  let apiCall;
  let showToast;

  beforeEach(async (t) => {
    state = await import('../src/js/modules/app-state.js');
    const { computeListDiff } =
      await import('../src/js/utils/save-optimizer.js');
    const { createAppListOperations } =
      await import('../src/js/modules/app-list-operations.js');
    const previousStorage = globalThis.localStorage;
    globalThis.localStorage = { setItem: mock.fn() };
    t.after(() => {
      if (previousStorage === undefined) delete globalThis.localStorage;
      else globalThis.localStorage = previousStorage;
      state.setLists({});
      state.getLastSavedSnapshots().clear();
    });
    state.setLists({});
    state.getLastSavedSnapshots().clear();
    apiCall = mock.fn(async () => ({ addedItems: [] }));
    showToast = mock.fn();
    operations = createAppListOperations({
      ...state,
      computeListDiff,
      apiCall,
      showToast,
      updateListNav: mock.fn(),
      logger: { log() {}, error() {} },
    });
  });

  for (const baseline of [[], [{ album_id: 'old', _id: 'old-item' }]]) {
    it(`PATCHes one addition from ${baseline.length ? 'a populated' : 'an empty'} saved baseline`, async () => {
      state.setListData('list-1', baseline);
      const added = { album_id: 'new', album: 'New', rank: 2, points: 10 };
      const optimistic = [...baseline, added];
      state.setListData('list-1', optimistic, false);
      apiCall.mock.mockImplementation(async () => ({
        addedItems: [{ album_id: 'new', _id: 'new-item' }],
      }));

      await operations.saveList('list-1', optimistic);

      assert.strictEqual(apiCall.mock.callCount(), 1);
      const [url, options] = apiCall.mock.calls[0].arguments;
      assert.strictEqual(url, '/api/lists/list-1/items');
      assert.strictEqual(options.method, 'PATCH');
      assert.deepStrictEqual(JSON.parse(options.body), {
        added: [
          { album_id: 'new', album: 'New', position: baseline.length + 1 },
        ],
        removed: [],
        updated: [],
      });
      assert.strictEqual(state.getListData('list-1').at(-1)._id, 'new-item');
      assert.strictEqual(added._id, undefined);
      assert.deepStrictEqual(state.getLastSavedSnapshots().get('list-1'), [
        ...baseline.map((item) => item.album_id),
        'new',
      ]);
      assert.deepStrictEqual(
        globalThis.localStorage.setItem.mock.calls.at(-1).arguments,
        [
          'list-snapshot-list-1',
          JSON.stringify({
            ids: [...state.getLastSavedSnapshots().get('list-1')],
            records: state.getLastSavedSnapshots().get('list-1').records,
          }),
        ]
      );
    });
  }

  it('serializes saves per list, rebases the second diff and merges assigned IDs while other lists save independently', async () => {
    state.setListData('list-1', []);
    state.setListData('list-2', []);
    const gate = Promise.withResolvers();
    const started = Promise.withResolvers();
    apiCall.mock.mockImplementation((url, options) => {
      const { added } = JSON.parse(options.body);
      if (url.includes('list-1') && added[0].album_id === 'a') {
        started.resolve();
        return gate.promise;
      }
      return Promise.resolve({
        addedItems: added.map((item) => ({
          album_id: item.album_id,
          _id: `item-${item.album_id}`,
        })),
      });
    });
    state.setListData('list-1', [{ album_id: 'a' }], false);
    const first = operations.saveList('list-1', state.getListData('list-1'));
    await started.promise;
    state.setListData('list-1', [{ album_id: 'a' }, { album_id: 'b' }], false);
    const second = operations.saveList('list-1', state.getListData('list-1'));
    state.setListData('list-2', [{ album_id: 'c' }], false);
    await operations.saveList('list-2', state.getListData('list-2'));
    assert.strictEqual(apiCall.mock.callCount(), 2);
    assert.deepStrictEqual(state.getLastSavedSnapshots().get('list-1'), []);
    assert.deepStrictEqual(state.getLastSavedSnapshots().get('list-2'), ['c']);

    gate.resolve({ addedItems: [{ album_id: 'a', _id: 'item-a' }] });
    await Promise.all([first, second]);

    assert.strictEqual(apiCall.mock.callCount(), 3);
    assert.deepStrictEqual(
      JSON.parse(apiCall.mock.calls[2].arguments[1].body),
      {
        added: [{ album_id: 'b', position: 2 }],
        removed: [],
        updated: [],
      }
    );
    assert.deepStrictEqual(state.getListData('list-1'), [
      { album_id: 'a', _id: 'item-a' },
      { album_id: 'b', _id: 'item-b' },
    ]);
    assert.deepStrictEqual(state.getLastSavedSnapshots().get('list-1'), [
      'a',
      'b',
    ]);
  });

  it('keeps field acknowledgements received during queued membership writes without saving unrelated drafts', async () => {
    const id = 'list-1';
    const original = {
      album_id: 'a',
      _id: 'item-a',
      comments: 'before',
      country: 'Norway',
    };
    state.setListData(id, [original, { album_id: 'b' }]);
    const started = Promise.withResolvers();
    const gate = Promise.withResolvers();
    apiCall.mock.mockImplementationOnce(() => {
      started.resolve();
      return gate.promise;
    });
    const optimistic = [original, { album_id: 'b' }, { album_id: 'c' }];
    state.setListData(id, optimistic, false);
    const adding = operations.saveList(id, optimistic);
    await started.promise;
    const removed = [original, optimistic[2]];
    state.setListData(id, removed, false);
    const removing = operations.saveList(id, removed);
    state.patchListItem(id, 'item-a', { comments: 'saved' });
    state.patchAlbumCopies('a', { country: 'Sweden' });
    state.setListData(
      id,
      [{ ...state.getListData(id)[0], comments_2: 'draft' }, removed[1]],
      false
    );
    gate.resolve({ addedItems: [{ album_id: 'c', _id: 'item-c' }] });
    await Promise.all([adding, removing]);
    assert.deepStrictEqual(
      apiCall.mock.calls.map((c) => c.arguments[1].method),
      ['PATCH', 'PATCH']
    );
    assert.deepStrictEqual(
      JSON.parse(apiCall.mock.calls[1].arguments[1].body).removed,
      ['b']
    );
    const saved = state.getLastSavedSnapshots().get(id);
    assert.deepStrictEqual([...saved], ['a', 'c']);
    assert.deepStrictEqual(JSON.parse(saved.records.a), {
      ...original,
      comments: 'saved',
      country: 'Sweden',
    });
    assert.strictEqual(state.getListData(id)[0].comments_2, 'draft');
  });

  it('carries confirmed metadata into a queued full save while keeping the requested edit', async () => {
    const id = 'list-1';
    const original = { album_id: 'a', _id: 'item-a', country: 'Norway' };
    state.setListData(id, [original]);
    const edited = { ...original, comments: 'My edit' };
    state.setListData(id, [edited], false);
    const saving = operations.saveList(id, [edited], undefined, {
      expectedRevision: 7,
    });
    state.patchAlbumCopies('a', { country: 'Sweden' });
    await saving;

    const expected = { ...edited, country: 'Sweden' };
    const [, options] = apiCall.mock.calls[0].arguments;
    assert.strictEqual(options.method, 'PUT');
    assert.strictEqual(options.headers['If-Match'], '"7"');
    assert.deepStrictEqual(JSON.parse(options.body), { data: [expected] });
    const saved = state.getLastSavedSnapshots().get(id);
    assert.deepStrictEqual(JSON.parse(saved.records.a), expected);
    assert.deepStrictEqual(state.getListData(id), [expected]);
  });

  it('queues reorders behind additions while tracking pending intent before its timer fires', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    state.setListData('list-1', [{ album_id: 'old', _id: 'item-old' }]);
    const saving = Promise.withResolvers();
    const started = Promise.withResolvers();
    apiCall.mock.mockImplementationOnce(() => {
      started.resolve();
      return saving.promise;
    });
    const added = [{ album_id: 'old', _id: 'item-old' }, { album_id: 'new' }];
    state.setListData('list-1', added, false);
    const add = operations.saveList('list-1', added);
    await started.promise;
    const reordered = [added[1], added[0]];
    state.setListData('list-1', reordered, false);
    const reorder = operations.debouncedSaveReorder('list-1', reordered);
    assert.strictEqual(operations.getListSaveState('list-1').pending, 2);
    const drained = operations.waitForListSaves('list-1');
    state.setListData('list-2', []);
    await operations.saveList('list-2', []);
    assert.strictEqual(apiCall.mock.callCount(), 2);
    saving.resolve({
      addedItems: [
        { inputAlbumId: 'new', album_id: 'canonical', _id: 'item-new' },
      ],
    });
    await Promise.all([add, reorder, drained]);
    assert.strictEqual(
      apiCall.mock.calls[2].arguments[0],
      '/api/lists/list-1/reorder'
    );
    assert.deepStrictEqual(
      JSON.parse(apiCall.mock.calls[2].arguments[1].body),
      {
        order: ['canonical', 'old'],
      }
    );
    assert.deepStrictEqual(state.getLastSavedSnapshots().get('list-1'), [
      'canonical',
      'old',
    ]);
    assert.deepStrictEqual(
      state.getListData('list-1').map((item) => item.album_id),
      ['canonical', 'old']
    );
    assert.strictEqual(operations.getListSaveState('list-1').pending, 0);
  });

  it('flushes a pending reorder before computing the following edit diff', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const a = { album_id: 'a', album: 'Original' };
    const b = { album_id: 'b', album: 'Second' };
    state.setListData('list-1', [a, b]);
    const reorder = operations.debouncedSaveReorder('list-1', [b, a]);
    const edited = [b, { ...a, album: 'Edited' }];
    state.setListData('list-1', edited, false);
    const save = operations.saveList('list-1', edited);
    await Promise.all([reorder, save]);
    assert.strictEqual(apiCall.mock.callCount(), 2);
    assert.strictEqual(
      apiCall.mock.calls[0].arguments[0],
      '/api/lists/list-1/reorder'
    );
    // The position-only diff must not swallow the album edit.
    assert.strictEqual(apiCall.mock.calls[1].arguments[1].method, 'PUT');
    assert.deepStrictEqual(
      JSON.parse(apiCall.mock.calls[1].arguments[1].body),
      { data: edited }
    );
  });

  it('retains the acknowledged snapshot and dirty state on reorder conflicts without retrying', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const a = { album_id: 'a' };
    const b = { album_id: 'b' };
    state.setListData('list-1', [a, b]);
    const conflict = Object.assign(new Error('Reload and reconcile'), {
      code: 'LIST_CONFLICT',
    });
    apiCall.mock.mockImplementation(async () => {
      throw conflict;
    });
    const first = operations.debouncedSaveReorder('list-1', [b, a]);
    const second = operations.debouncedSaveReorder('list-1', [b, a]);
    assert.strictEqual(first, second);
    const rejected = [first, second].map((result) =>
      assert.rejects(result, { code: 'LIST_CONFLICT' })
    );
    await operations.waitForListSaves('list-1');
    await Promise.all(rejected);
    assert.strictEqual(apiCall.mock.callCount(), 1);
    assert.deepStrictEqual(state.getLastSavedSnapshots().get('list-1'), [
      'a',
      'b',
    ]);
    assert.strictEqual(operations.getListSaveState('list-1').dirty, true);
    assert.strictEqual(operations.getListSaveState('list-1').pending, 0);
    // Explicit retry succeeds; the failed batch is not replayed automatically.
    apiCall.mock.mockImplementation(async () => ({}));
    const retry = operations.debouncedSaveReorder('list-1', [b, a]);
    await operations.waitForListSaves('list-1');
    await retry;
    assert.strictEqual(operations.getListSaveState('list-1').dirty, false);
  });

  it('prunes a failed addition from an already-queued save but allows an explicit later retry', async () => {
    state.setListData('list-1', []);
    const gate = Promise.withResolvers();
    const started = Promise.withResolvers();
    apiCall.mock.mockImplementationOnce(() => {
      started.resolve();
      return gate.promise;
    });
    state.setListData('list-1', [{ album_id: 'a' }], false);
    const first = operations.saveList('list-1', state.getListData('list-1'));
    const rejected = assert.rejects(first, /offline/);
    await started.promise;
    state.setListData('list-1', [{ album_id: 'a' }, { album_id: 'b' }], false);
    const second = operations.saveList('list-1', state.getListData('list-1'));
    apiCall.mock.mockImplementation(() => {
      assert.deepStrictEqual(state.getLastSavedSnapshots().get('list-1'), []);
      return Promise.resolve({ addedItems: [] });
    });
    gate.reject(new Error('offline'));
    await rejected;
    await second;

    assert.strictEqual(apiCall.mock.callCount(), 2);
    assert.strictEqual(apiCall.mock.calls[1].arguments[1].method, 'PATCH');
    assert.deepStrictEqual(
      JSON.parse(apiCall.mock.calls[1].arguments[1].body).added,
      [{ album_id: 'b', position: 1 }]
    );
    assert.deepStrictEqual(state.getListData('list-1'), [{ album_id: 'b' }]);
    assert.deepStrictEqual(state.getLastSavedSnapshots().get('list-1'), ['b']);
    assert.strictEqual(showToast.mock.callCount(), 1);

    apiCall.mock.mockImplementation(async () => ({
      addedItems: [{ album_id: 'a', _id: 'item-a' }],
    }));
    state.setListData('list-1', [{ album_id: 'b' }, { album_id: 'a' }], false);
    await operations.saveList('list-1', state.getListData('list-1'));

    assert.strictEqual(apiCall.mock.callCount(), 3);
    assert.strictEqual(apiCall.mock.calls[2].arguments[1].method, 'PATCH');
    assert.deepStrictEqual(
      JSON.parse(apiCall.mock.calls[2].arguments[1].body),
      {
        added: [{ album_id: 'a', position: 2 }],
        removed: [],
        updated: [],
      }
    );
    assert.deepStrictEqual(state.getListData('list-1'), [
      { album_id: 'b' },
      { album_id: 'a', _id: 'item-a' },
    ]);
    assert.deepStrictEqual(state.getLastSavedSnapshots().get('list-1'), [
      'b',
      'a',
    ]);
  });

  it('invalidates the failed addition across three queued saves while allowing a retry queued after failure before they drain', async () => {
    const old = { album_id: 'old', _id: 'old-item', comment: 'Original' };
    state.setListData('list-1', [old]);
    const responses = Array.from({ length: 5 }, () => Promise.withResolvers());
    const started = Array.from({ length: 5 }, () => Promise.withResolvers());
    let request = 0;
    apiCall.mock.mockImplementation(() => {
      const index = request++;
      started[index].resolve();
      return responses[index].promise;
    });
    state.setListData('list-1', [old, { album_id: 'a' }], false);
    const first = operations.saveList('list-1', state.getListData('list-1'));
    const rejected = assert.rejects(first, /addition failed/);
    await started[0].promise;
    const queued = [];
    for (let index = 1; index <= 3; index++) {
      state.setListData(
        'list-1',
        [{ ...old, comment: `Edit ${index}` }, { album_id: 'a' }],
        false
      );
      queued.push(operations.saveList('list-1', state.getListData('list-1')));
    }
    assert.strictEqual(apiCall.mock.callCount(), 1);
    responses[0].reject(new Error('addition failed'));
    await rejected;
    await started[1].promise;
    assert.deepStrictEqual(state.getLastSavedSnapshots().get('list-1'), [
      'old',
    ]);
    const retryData = [{ ...old, comment: 'Edit 3' }, { album_id: 'a' }];
    state.setListData('list-1', retryData, false);
    const retry = operations.saveList('list-1', retryData);

    for (let index = 1; index <= 3; index++) {
      await started[index].promise;
      const [url, options] = apiCall.mock.calls[index].arguments;
      assert.strictEqual(url, '/api/lists/list-1');
      assert.strictEqual(options.method, 'PUT');
      assert.deepStrictEqual(JSON.parse(options.body), {
        data: [{ ...old, comment: `Edit ${index}` }],
      });
      responses[index].resolve({});
      await queued[index - 1];
      assert.deepStrictEqual(state.getLastSavedSnapshots().get('list-1'), [
        'old',
      ]);
    }
    await started[4].promise;
    assert.strictEqual(apiCall.mock.callCount(), 5);
    assert.strictEqual(apiCall.mock.calls[4].arguments[1].method, 'PATCH');
    assert.deepStrictEqual(
      JSON.parse(apiCall.mock.calls[4].arguments[1].body),
      {
        added: [{ album_id: 'a', position: 2 }],
        removed: [],
        updated: [],
      }
    );
    responses[4].resolve({ addedItems: [{ album_id: 'a', _id: 'item-a' }] });
    await retry;
    assert.deepStrictEqual(state.getListData('list-1'), [
      { ...old, comment: 'Edit 3' },
      { album_id: 'a', _id: 'item-a' },
    ]);
    assert.deepStrictEqual(state.getLastSavedSnapshots().get('list-1'), [
      'old',
      'a',
    ]);
    assert.strictEqual(operations.getListSaveState('list-1').pending, 0);
  });

  for (const inPlace of [false, true]) {
    it(`preserves a newer ${inPlace ? 'in-place edit' : 'optimistic replacement'} while merging only missing IDs`, async () => {
      state.setListData('list-1', []);
      const gate = Promise.withResolvers();
      const started = Promise.withResolvers();
      apiCall.mock.mockImplementation(() => {
        started.resolve();
        return gate.promise;
      });
      state.setListData(
        'list-1',
        [{ album_id: 'a', album: 'Before' }, { album_id: 'b' }],
        false
      );
      const saving = operations.saveList('list-1', state.getListData('list-1'));
      await started.promise;
      const newer = inPlace
        ? state.getListData('list-1')
        : globalThis.structuredClone(state.getListData('list-1'));
      newer[0].album = 'Edited';
      newer[1]._id = 'newer-item-b';
      newer.push({ album_id: 'c' });
      if (!inPlace) state.setListData('list-1', newer, false);
      gate.resolve({
        addedItems: [
          { album_id: 'a', _id: 'item-a' },
          { album_id: 'b', _id: 'stale-item-b' },
        ],
      });
      await saving;

      assert.deepStrictEqual(state.getListData('list-1'), [
        { album_id: 'a', album: 'Edited', _id: 'item-a' },
        { album_id: 'b', _id: 'newer-item-b' },
        { album_id: 'c' },
      ]);
      assert.deepStrictEqual(state.getLastSavedSnapshots().get('list-1'), [
        'a',
        'b',
      ]);
    });
  }
});
