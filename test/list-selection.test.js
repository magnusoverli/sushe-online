const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');

// Last selected list accessors backed by the fake window object.
const withLastSelected = (win) => ({
  win,
  getLastSelectedList: () => win.lastSelectedList,
  setLastSelectedList: (listId) => {
    win.lastSelectedList = listId;
  },
});

describe('list-selection module', () => {
  let createListSelection;

  beforeEach(async () => {
    const module = await import('../src/js/modules/list-selection.js');
    createListSelection = module.createListSelection;
  });

  it('clears deleted list rows, subscription and last selection', async () => {
    const container = { innerHTML: 'Stale album' };
    const fab = { style: { display: 'flex' } };
    const win = { lastSelectedList: 'deleted' };
    const unsubscribed = [];
    const removed = [];
    const { selectList } = createListSelection({
      ...withLastSelected(win),
      doc: { getElementById: (id) => (id === 'addAlbumFAB' ? fab : container) },
      storage: { removeItem: (key) => removed.push(key) },
      getCurrentListId: () => 'deleted',
      getLists: () => ({}),
      getRealtimeSyncModuleInstance: () => ({
        unsubscribeFromList: (id) => unsubscribed.push(id),
      }),
      setCurrentListId() {},
      setCurrentRecommendationsYear() {},
      updateListNavActiveState() {},
      updateHeaderTitle() {},
      showToast: assert.fail,
    });
    await selectList(null);
    assert.deepStrictEqual(unsubscribed, ['deleted']);
    assert.deepStrictEqual(removed, ['lastSelectedList']);
    assert.strictEqual(win.lastSelectedList, null);
    assert.strictEqual(fab.style.display, 'none');
    assert.match(container.innerHTML, /No list selected/);
  });

  it('selects list, fetches data, renders, and persists preference', async () => {
    const apiCalls = [];
    const states = [];
    const toasts = [];
    let currentListId = 'old-list';
    let listData = [{ album_id: 'cached' }];
    let spinnerTarget = null;

    const fab = { style: { display: '' } };
    const container = {};

    const rtSync = {
      unsubscribed: [],
      subscribed: [],
      unsubscribeFromList(id) {
        this.unsubscribed.push(id);
      },
      subscribeToList(id) {
        this.subscribed.push(id);
      },
    };

    const storageWrites = [];

    const { selectList } = createListSelection({
      doc: {
        getElementById(id) {
          if (id === 'addAlbumFAB') return fab;
          if (id === 'albumContainer') return container;
          return null;
        },
      },
      ...withLastSelected({ lastSelectedList: null }),
      storage: {
        setItem(key, value) {
          storageWrites.push([key, value]);
        },
      },
      logger: {
        warn() {},
      },
      setCurrentListId(id) {
        currentListId = id;
        states.push(['setCurrentListId', id]);
      },
      setCurrentRecommendationsYear(year) {
        states.push(['setCurrentRecommendationsYear', year]);
      },
      getCurrentListId: () => currentListId,
      getRealtimeSyncModuleInstance: () => rtSync,
      getLists: () => ({ 'list-1': { name: 'List One' } }),
      updateListNavActiveState(listId) {
        states.push(['updateListNavActiveState', listId]);
      },
      updateHeaderTitle(name) {
        states.push(['updateHeaderTitle', name]);
      },
      showLoadingSpinner(target) {
        spinnerTarget = target;
      },
      getListData: () => listData,
      isListDataLoaded: () => false,
      apiCall: async (url, options) => {
        apiCalls.push([url, options]);
        if (url === '/api/lists/list-1?profile=core') {
          return [{ album_id: 'fetched' }];
        }
        if (url === '/api/lists/list-1') {
          return [{ album_id: 'fetched' }];
        }
        return { success: true };
      },
      setListData(id, data) {
        listData = data;
        states.push(['setListData', id, data]);
      },
      displayAlbums(data, options) {
        states.push(['displayAlbums', data, options]);
      },
      showToast: (...args) => toasts.push(args),
    });

    await selectList('list-1');
    await Promise.resolve();

    assert.deepStrictEqual(rtSync.unsubscribed, ['old-list']);
    assert.deepStrictEqual(rtSync.subscribed, ['list-1']);
    assert.strictEqual(fab.style.display, 'flex');
    assert.strictEqual(spinnerTarget, container);
    assert.deepStrictEqual(storageWrites, [['lastSelectedList', 'list-1']]);
    assert.deepStrictEqual(apiCalls[0], [
      '/api/lists/list-1?profile=core',
      { signal: apiCalls[0][1].signal },
    ]);
    assert.strictEqual(apiCalls[1][0], '/api/user/last-list');
    assert.strictEqual(apiCalls[1][1].signal, apiCalls[0][1].signal);
    assert.deepStrictEqual(states[1], ['setCurrentRecommendationsYear', null]);
    assert.deepStrictEqual(states[4], [
      'setListData',
      'list-1',
      [{ album_id: 'fetched' }],
    ]);
    assert.deepStrictEqual(states[5], [
      'displayAlbums',
      [{ album_id: 'fetched' }],
      { forceFullRebuild: true },
    ]);
    assert.deepStrictEqual(toasts, []);
  });

  it('uses cached list data when already loaded', async () => {
    const apiCalls = [];
    let currentListId = null;
    const cached = [{ album_id: 'cached-1' }];
    const rendered = [];

    const { selectList } = createListSelection({
      doc: {
        getElementById() {
          return null;
        },
      },
      ...withLastSelected({ lastSelectedList: 'list-2' }),
      storage: { setItem() {} },
      logger: { warn() {} },
      setCurrentListId(id) {
        currentListId = id;
      },
      setCurrentRecommendationsYear() {},
      getCurrentListId: () => currentListId,
      getRealtimeSyncModuleInstance: () => null,
      getLists: () => ({ 'list-2': { name: 'List Two' } }),
      updateListNavActiveState() {},
      updateHeaderTitle() {},
      showLoadingSpinner() {},
      getListData: () => cached,
      isListDataLoaded: () => true,
      apiCall: async (...args) => {
        apiCalls.push(args);
        return { success: true };
      },
      setListData() {
        throw new Error('should not set list data when cached');
      },
      displayAlbums(data, options) {
        rendered.push([data, options]);
      },
      showToast() {},
    });

    await selectList('list-2');

    assert.strictEqual(apiCalls.length, 0);
    assert.deepStrictEqual(rendered[0], [cached, { forceFullRebuild: true }]);
  });

  it('force refreshes loaded data and forwards the selection signal', async () => {
    const apiCalls = [];
    const setListDataCalls = [];
    let currentListId = null;

    const { selectList } = createListSelection({
      doc: { getElementById: () => null },
      ...withLastSelected({ lastSelectedList: 'list-1' }),
      storage: { setItem() {} },
      logger: { warn() {} },
      schedulePostRenderTask() {},
      setCurrentListId(id) {
        currentListId = id;
      },
      setCurrentRecommendationsYear() {},
      getCurrentListId: () => currentListId,
      getRealtimeSyncModuleInstance: () => null,
      getLists: () => ({ 'list-1': { name: 'List One' } }),
      updateListNavActiveState() {},
      updateHeaderTitle() {},
      showLoadingSpinner() {},
      getListData: () => [{ album_id: 'cached' }],
      isListDataLoaded: () => true,
      getListDataProfile: () => 'full',
      apiCall: async (...args) => {
        apiCalls.push(args);
        return [{ album_id: 'refreshed' }];
      },
      setListData(...args) {
        setListDataCalls.push(args);
      },
      displayAlbums() {},
      showToast() {},
    });

    await selectList('list-1', { forceRefresh: true });

    assert.strictEqual(apiCalls.length, 1);
    assert.strictEqual(apiCalls[0][0], '/api/lists/list-1?profile=core');
    assert.ok(apiCalls[0][1].signal);
    assert.deepStrictEqual(setListDataCalls, [
      ['list-1', [{ album_id: 'refreshed' }], true, { profile: 'core' }],
    ]);
  });

  it('prevents an older same-list selection from writing fetched data', async () => {
    let resolveFirstFetch;
    let currentListId = null;
    let coreFetchCount = 0;
    const fetchSignals = [];
    const setListDataCalls = [];
    const renderCalls = [];

    const { selectList } = createListSelection({
      doc: { getElementById: () => null },
      ...withLastSelected({ lastSelectedList: 'list-1' }),
      storage: { setItem() {} },
      logger: { warn() {} },
      schedulePostRenderTask() {},
      setCurrentListId(id) {
        currentListId = id;
      },
      setCurrentRecommendationsYear() {},
      getCurrentListId: () => currentListId,
      getRealtimeSyncModuleInstance: () => null,
      getLists: () => ({ 'list-1': { name: 'List One' } }),
      updateListNavActiveState() {},
      updateHeaderTitle() {},
      showLoadingSpinner() {},
      getListData: () => null,
      isListDataLoaded: () => false,
      getListDataProfile: () => 'full',
      apiCall: async (url, options) => {
        if (url !== '/api/lists/list-1?profile=core') return { success: true };
        coreFetchCount += 1;
        fetchSignals.push(options.signal);
        if (coreFetchCount === 1) {
          return new Promise((resolve) => {
            resolveFirstFetch = resolve;
          });
        }
        return [{ album_id: 'new' }];
      },
      setListData(...args) {
        setListDataCalls.push(args);
      },
      displayAlbums(...args) {
        renderCalls.push(args);
      },
      showToast() {},
    });

    const firstSelection = selectList('list-1');
    await new Promise((resolve) => setImmediate(resolve));
    await selectList('list-1');

    assert.strictEqual(fetchSignals[0].aborted, true);
    assert.strictEqual(fetchSignals[1].aborted, false);
    resolveFirstFetch([{ album_id: 'old' }]);
    await firstSelection;

    assert.deepStrictEqual(
      setListDataCalls.map((call) => call[1]),
      [[{ album_id: 'new' }]]
    );
    assert.deepStrictEqual(
      renderCalls.map((call) => call[0]),
      [[{ album_id: 'new' }]]
    );
  });

  it('only lets the current selection complete the server preference write', async () => {
    const preferenceResolvers = new Map();
    const win = { lastSelectedList: null };
    let currentListId = null;

    const { selectList } = createListSelection({
      doc: { getElementById: () => null },
      ...withLastSelected(win),
      storage: { setItem() {} },
      logger: { warn() {} },
      schedulePostRenderTask() {},
      setCurrentListId(id) {
        currentListId = id;
      },
      setCurrentRecommendationsYear() {},
      getCurrentListId: () => currentListId,
      getRealtimeSyncModuleInstance: () => null,
      getLists: () => ({
        'list-1': { name: 'List One' },
        'list-2': { name: 'List Two' },
      }),
      updateListNavActiveState() {},
      updateHeaderTitle() {},
      showLoadingSpinner() {},
      getListData: (listId) => [{ album_id: listId }],
      isListDataLoaded: () => true,
      getListDataProfile: () => 'full',
      apiCall: async (url, options) => {
        if (url !== '/api/user/last-list') return { success: true };
        const listId = JSON.parse(options.body).listId;
        return new Promise((resolve) => {
          preferenceResolvers.set(listId, resolve);
        });
      },
      setListData() {},
      displayAlbums() {},
      showToast() {},
    });

    await selectList('list-1');
    await selectList('list-2');

    preferenceResolvers.get('list-1')({ success: true });
    await new Promise((resolve) => setImmediate(resolve));
    assert.strictEqual(win.lastSelectedList, null);

    preferenceResolvers.get('list-2')({ success: true });
    await new Promise((resolve) => setImmediate(resolve));
    assert.strictEqual(win.lastSelectedList, 'list-2');
  });

  it('shows list-data error toast when fetch fails', async () => {
    const toasts = [];
    const warnings = [];
    let currentListId = null;

    const { selectList } = createListSelection({
      doc: {
        getElementById() {
          return null;
        },
      },
      ...withLastSelected({ lastSelectedList: null }),
      storage: { setItem() {} },
      logger: {
        warn: (...args) => warnings.push(args),
      },
      setCurrentListId(id) {
        currentListId = id;
      },
      setCurrentRecommendationsYear() {},
      getCurrentListId: () => currentListId,
      getRealtimeSyncModuleInstance: () => null,
      getLists: () => ({ bad: { name: 'Bad List' } }),
      updateListNavActiveState() {},
      updateHeaderTitle() {},
      showLoadingSpinner() {},
      getListData: () => null,
      isListDataLoaded: () => false,
      apiCall: async (url) => {
        if (url.startsWith('/api/lists/')) {
          throw new Error('fetch failed');
        }
        return { success: true };
      },
      setListData() {},
      displayAlbums() {},
      showToast: (...args) => toasts.push(args),
    });

    await selectList('bad');

    assert.deepStrictEqual(toasts[0], ['Error loading list data', 'error']);
    assert.strictEqual(warnings[0][0], 'Failed to fetch list data:');
  });

  it('warns and continues when storage quota is exceeded', async () => {
    const warnings = [];
    let currentListId = null;

    const { selectList } = createListSelection({
      doc: {
        getElementById() {
          return null;
        },
      },
      ...withLastSelected({ lastSelectedList: 'quota-list' }),
      storage: {
        setItem() {
          const error = new Error('quota');
          error.name = 'QuotaExceededError';
          throw error;
        },
      },
      logger: {
        warn: (...args) => warnings.push(args),
      },
      setCurrentListId(id) {
        currentListId = id;
      },
      setCurrentRecommendationsYear() {},
      getCurrentListId: () => currentListId,
      getRealtimeSyncModuleInstance: () => null,
      getLists: () => ({ 'quota-list': { name: 'Quota List' } }),
      updateListNavActiveState() {},
      updateHeaderTitle() {},
      showLoadingSpinner() {},
      getListData: () => [],
      isListDataLoaded: () => true,
      apiCall: async () => ({ success: true }),
      setListData() {},
      displayAlbums() {},
      showToast() {},
    });

    await selectList('quota-list');

    assert.deepStrictEqual(warnings[0], [
      'LocalStorage quota exceeded, skipping lastSelectedList save',
    ]);
  });

  it('incrementally hydrates full-profile details when order is unchanged', async () => {
    const scheduledTasks = [];
    const apiCalls = [];
    const setListDataCalls = [];
    const renderCalls = [];
    let currentListId = null;

    const { selectList, ensureListDetails } = createListSelection({
      doc: {
        getElementById() {
          return null;
        },
      },
      ...withLastSelected({ lastSelectedList: 'list-1' }),
      storage: { setItem() {} },
      logger: { warn() {} },
      schedulePostRenderTask(task, options) {
        scheduledTasks.push({ task, options });
      },
      setCurrentListId(id) {
        currentListId = id;
      },
      setCurrentRecommendationsYear() {},
      getCurrentListId: () => currentListId,
      getRealtimeSyncModuleInstance: () => null,
      getLists: () => ({ 'list-1': { name: 'List One' } }),
      updateListNavActiveState() {},
      updateHeaderTitle() {},
      showLoadingSpinner() {},
      getListData: () => [{ _id: 'item-1', album_id: 'album-1' }],
      isListDataLoaded: () => true,
      isListDataFullyLoaded: () => false,
      getListDataProfile: () => 'core',
      apiCall: async (url, options) => {
        apiCalls.push([url, options]);
        return [
          {
            _id: 'item-1',
            album_id: 'album-1',
            summary: 'Hydrated summary',
          },
        ];
      },
      setListData(...args) {
        setListDataCalls.push(args);
      },
      displayAlbums(...args) {
        renderCalls.push(args);
      },
      showToast() {},
    });

    await selectList('list-1');

    assert.deepStrictEqual(renderCalls[0], [
      [{ _id: 'item-1', album_id: 'album-1' }],
      { forceFullRebuild: true },
    ]);
    assert.strictEqual(scheduledTasks.length, 1);
    assert.deepStrictEqual(scheduledTasks[0].options, { timeoutMs: 2500 });
    assert.strictEqual(apiCalls.length, 0);

    const loading = ensureListDetails('list-1');
    scheduledTasks[0].task();
    await loading;
    assert.strictEqual(apiCalls.length, 1);
    assert.strictEqual(apiCalls[0][0], '/api/lists/list-1');
    assert.ok(apiCalls[0][1].signal);
    assert.deepStrictEqual(setListDataCalls[0], [
      'list-1',
      [
        {
          _id: 'item-1',
          album_id: 'album-1',
          summary: 'Hydrated summary',
        },
      ],
      true,
      { profile: 'full' },
    ]);
    assert.strictEqual(renderCalls.length, 2);
    assert.deepStrictEqual(renderCalls[1], [
      [{ _id: 'item-1', album_id: 'album-1', summary: 'Hydrated summary' }],
      { hydrate: true },
    ]);
  });

  it('rerenders hydrated data when item order changed', async () => {
    const scheduledTasks = [];
    const renderCalls = [];
    let currentListId = null;

    const { selectList } = createListSelection({
      doc: {
        getElementById() {
          return null;
        },
      },
      ...withLastSelected({ lastSelectedList: 'list-1' }),
      storage: { setItem() {} },
      logger: { warn() {} },
      schedulePostRenderTask(task, options) {
        scheduledTasks.push({ task, options });
      },
      setCurrentListId(id) {
        currentListId = id;
      },
      setCurrentRecommendationsYear() {},
      getCurrentListId: () => currentListId,
      getRealtimeSyncModuleInstance: () => null,
      getLists: () => ({ 'list-1': { name: 'List One' } }),
      updateListNavActiveState() {},
      updateHeaderTitle() {},
      showLoadingSpinner() {},
      getListData: () => [
        { _id: 'item-1', album_id: 'album-1' },
        { _id: 'item-2', album_id: 'album-2' },
      ],
      isListDataLoaded: () => true,
      isListDataFullyLoaded: () => false,
      getListDataProfile: () => 'core',
      apiCall: async () => [
        { _id: 'item-2', album_id: 'album-2' },
        { _id: 'item-1', album_id: 'album-1' },
      ],
      setListData() {},
      displayAlbums(...args) {
        renderCalls.push(args);
      },
      showToast() {},
    });

    await selectList('list-1');
    scheduledTasks[0].task();
    await new Promise((resolve) => setImmediate(resolve));

    assert.strictEqual(renderCalls.length, 2);
    assert.deepStrictEqual(renderCalls[1], [
      [
        { _id: 'item-2', album_id: 'album-2' },
        { _id: 'item-1', album_id: 'album-1' },
      ],
      { hydrate: true },
    ]);
  });

  it('renders the selected list while first-screen covers are still loading', async () => {
    const images = [];
    const timers = new Map();
    const renderCalls = [];
    let nextTimerId = 1;
    let currentListId = null;

    const { selectList } = createListSelection({
      doc: {
        getElementById() {
          return null;
        },
      },
      ...withLastSelected({ lastSelectedList: 'list-1', innerWidth: 1280 }),
      storage: { setItem() {} },
      logger: { warn() {} },
      setTimeoutFn(callback, ms) {
        const id = nextTimerId;
        nextTimerId += 1;
        timers.set(id, { callback, ms });
        return id;
      },
      clearTimeoutFn(id) {
        timers.delete(id);
      },
      schedulePostRenderTask() {},
      createImage() {
        const image = {
          complete: false,
          naturalWidth: 0,
          decode: () => Promise.resolve(),
        };
        Object.defineProperty(image, 'src', {
          set(value) {
            image.srcValue = value;
            images.push(image);
          },
        });
        return image;
      },
      setCurrentListId(id) {
        currentListId = id;
      },
      setCurrentRecommendationsYear() {},
      getCurrentListId: () => currentListId,
      getRealtimeSyncModuleInstance: () => null,
      getLists: () => ({ 'list-1': { name: 'List One' } }),
      updateListNavActiveState() {},
      updateHeaderTitle() {},
      showLoadingSpinner() {},
      getListData: () => [
        { album_id: 'album-1', cover_thumb_url: '/thumb-1.jpg' },
        { album_id: 'album-2', cover_thumb_url: '/thumb-2.jpg' },
      ],
      isListDataLoaded: () => true,
      getListDataProfile: () => 'full',
      apiCall: async () => ({ success: true }),
      setListData() {},
      displayAlbums(...args) {
        renderCalls.push(args);
      },
      showToast() {},
    });

    const selectPromise = selectList('list-1');
    await new Promise((resolve) => setImmediate(resolve));

    assert.deepStrictEqual(
      images.map((image) => image.srcValue),
      ['/thumb-1.jpg', '/thumb-2.jpg']
    );
    assert.strictEqual(renderCalls.length, 1);
    assert.strictEqual([...timers.values()][0].ms, 650);

    images[0].onload();
    await new Promise((resolve) => setImmediate(resolve));
    assert.strictEqual(renderCalls.length, 1);

    images[1].onload();
    await selectPromise;
    await new Promise((resolve) => setImmediate(resolve));

    assert.strictEqual(renderCalls.length, 1);
    assert.strictEqual(timers.size, 0);
  });

  it('does not render again if selection changes during cover preload', async () => {
    const timers = [];
    const renderCalls = [];
    let currentListId = null;

    const { selectList } = createListSelection({
      doc: {
        getElementById() {
          return null;
        },
      },
      ...withLastSelected({ lastSelectedList: 'list-1', innerWidth: 1280 }),
      storage: { setItem() {} },
      logger: { warn() {} },
      setTimeoutFn(callback, ms) {
        timers.push({ callback, ms });
        return timers.length;
      },
      clearTimeoutFn() {},
      schedulePostRenderTask() {},
      createImage() {
        const image = { complete: false, naturalWidth: 0 };
        Object.defineProperty(image, 'src', { set() {} });
        return image;
      },
      setCurrentListId(id) {
        currentListId = id;
      },
      setCurrentRecommendationsYear() {},
      getCurrentListId: () => currentListId,
      getRealtimeSyncModuleInstance: () => null,
      getLists: () => ({ 'list-1': { name: 'List One' } }),
      updateListNavActiveState() {},
      updateHeaderTitle() {},
      showLoadingSpinner() {},
      getListData: () => [
        { album_id: 'album-1', cover_thumb_url: '/thumb-1.jpg' },
      ],
      isListDataLoaded: () => true,
      getListDataProfile: () => 'full',
      apiCall: async () => ({ success: true }),
      setListData() {},
      displayAlbums(...args) {
        renderCalls.push(args);
      },
      showToast() {},
    });

    const selectPromise = selectList('list-1');
    await new Promise((resolve) => setImmediate(resolve));

    currentListId = 'other-list';
    timers[0].callback();
    await selectPromise;

    assert.strictEqual(renderCalls.length, 1);
  });

  it('does not wait for a cover preload timeout', async () => {
    const timers = [];
    const renderCalls = [];
    let currentListId = null;

    const { selectList } = createListSelection({
      doc: {
        getElementById() {
          return null;
        },
      },
      ...withLastSelected({ lastSelectedList: 'list-1', innerWidth: 1280 }),
      storage: { setItem() {} },
      logger: { warn() {} },
      setTimeoutFn(callback, ms) {
        timers.push({ callback, ms });
        return timers.length;
      },
      clearTimeoutFn() {},
      schedulePostRenderTask() {},
      createImage() {
        const image = { complete: false, naturalWidth: 0 };
        Object.defineProperty(image, 'src', { set() {} });
        return image;
      },
      setCurrentListId(id) {
        currentListId = id;
      },
      setCurrentRecommendationsYear() {},
      getCurrentListId: () => currentListId,
      getRealtimeSyncModuleInstance: () => null,
      getLists: () => ({ 'list-1': { name: 'List One' } }),
      updateListNavActiveState() {},
      updateHeaderTitle() {},
      showLoadingSpinner() {},
      getListData: () => [
        { album_id: 'album-1', cover_thumb_url: '/thumb-1.jpg' },
      ],
      isListDataLoaded: () => true,
      getListDataProfile: () => 'full',
      apiCall: async () => ({ success: true }),
      setListData() {},
      displayAlbums(...args) {
        renderCalls.push(args);
      },
      showToast() {},
    });

    const selectPromise = selectList('list-1');
    await new Promise((resolve) => setImmediate(resolve));

    assert.strictEqual(renderCalls.length, 1);
    assert.strictEqual(timers[0].ms, 650);

    timers[0].callback();
    await selectPromise;

    assert.strictEqual(renderCalls.length, 1);
  });

  it('limits cover preloads to the first screen by viewport size', async () => {
    const albums = Array.from({ length: 20 }, (_, index) => ({
      album_id: `album-${index}`,
      cover_thumb_url: `/thumb-${index}.jpg`,
    }));

    async function getPreloadedCoverCount(innerWidth) {
      const images = [];
      let currentListId = null;

      const { selectList } = createListSelection({
        doc: {
          getElementById() {
            return null;
          },
        },
        ...withLastSelected({ lastSelectedList: 'list-1', innerWidth }),
        storage: { setItem() {} },
        logger: { warn() {} },
        setTimeoutFn() {
          return 1;
        },
        clearTimeoutFn() {},
        schedulePostRenderTask() {},
        createImage() {
          const image = {
            complete: true,
            naturalWidth: 1,
            decode: () => Promise.resolve(),
          };
          Object.defineProperty(image, 'src', {
            set(value) {
              images.push(value);
            },
          });
          return image;
        },
        setCurrentListId(id) {
          currentListId = id;
        },
        setCurrentRecommendationsYear() {},
        getCurrentListId: () => currentListId,
        getRealtimeSyncModuleInstance: () => null,
        getLists: () => ({ 'list-1': { name: 'List One' } }),
        updateListNavActiveState() {},
        updateHeaderTitle() {},
        showLoadingSpinner() {},
        getListData: () => albums,
        isListDataLoaded: () => true,
        getListDataProfile: () => 'full',
        apiCall: async () => ({ success: true }),
        setListData() {},
        displayAlbums() {},
        showToast() {},
      });

      await selectList('list-1');

      return images.length;
    }

    assert.strictEqual(await getPreloadedCoverCount(1280), 16);
    assert.strictEqual(await getPreloadedCoverCount(390), 8);
  });

  it('skips deferred list work after switching lists', async () => {
    const scheduledTasks = [];
    const apiCalls = [];
    let currentListId = null;

    const { selectList } = createListSelection({
      doc: {
        getElementById() {
          return null;
        },
      },
      ...withLastSelected({ lastSelectedList: 'list-1' }),
      storage: { setItem() {} },
      logger: { warn() {} },
      schedulePostRenderTask(task, options) {
        scheduledTasks.push({ task, options });
      },
      setCurrentListId(id) {
        currentListId = id;
      },
      setCurrentRecommendationsYear() {},
      getCurrentListId: () => currentListId,
      getRealtimeSyncModuleInstance: () => null,
      getLists: () => ({ 'list-1': { name: 'List One' } }),
      updateListNavActiveState() {},
      updateHeaderTitle() {},
      showLoadingSpinner() {},
      getListData: () => [{ album_id: 'core' }],
      isListDataLoaded: () => true,
      isListDataFullyLoaded: () => false,
      getListDataProfile: () => 'core',
      apiCall: async (url, options) => {
        apiCalls.push([url, options]);
        return [{ album_id: 'full' }];
      },
      setListData() {},
      displayAlbums() {},
      showToast() {},
    });

    await selectList('list-1');
    currentListId = 'other-list';

    scheduledTasks[0].task();
    await new Promise((resolve) => setImmediate(resolve));

    assert.deepStrictEqual(apiCalls, []);
  });
});
