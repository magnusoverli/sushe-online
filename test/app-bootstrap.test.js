const { describe, it, beforeEach, mock } = require('node:test');
const assert = require('node:assert');

describe('app-bootstrap module', () => {
  let createAppBootstrap;

  beforeEach(async () => {
    const module = await import('../src/js/modules/app-bootstrap.js');
    createAppBootstrap = module.createAppBootstrap;
  });

  it('skips app initialization on auth pages', () => {
    let domReadyHandler = null;
    const doc = {
      addEventListener(eventName, handler) {
        if (eventName === 'DOMContentLoaded') {
          domReadyHandler = handler;
        }
      },
      getElementById() {
        return null;
      },
    };

    const loadLists = mock.fn(() => Promise.resolve());
    const initColumnConfig = mock.fn();

    const bootstrap = createAppBootstrap({
      doc,
      win: { location: { pathname: '/login' } },
      convertFlashToToast: mock.fn(),
      initColumnConfig,
      loadLists,
      initializeSettingsDrawer: mock.fn(),
      initAboutModal: mock.fn(),
      initializeSidebarCollapse: mock.fn(),
      cleanupLegacyListCache: mock.fn(),
      hydrateSidebarFromCachedNames: mock.fn(),
      getLists: mock.fn(() => ({})),
      updateListNav: mock.fn(),
      initializeContextMenu: mock.fn(),
      initializeAlbumContextMenu: mock.fn(),
      getRecommendationsModule: () => ({
        initializeRecommendationContextMenu: mock.fn(),
      }),
      getListCrudModule: () => ({
        initializeCategoryContextMenu: mock.fn(),
        initializeCreateList: mock.fn(),
        initializeCreateCollection: mock.fn(),
        initializeRenameList: mock.fn(),
      }),
      initializeImportConflictHandling: mock.fn(),
      initializeRealtimeSync: mock.fn(),
      initializeFileImportHandlers: mock.fn(),
      checkListSetupStatus: mock.fn(() => Promise.resolve()),
      showToast: mock.fn(),
    });

    bootstrap.initialize();
    assert.strictEqual(typeof domReadyHandler, 'function');

    domReadyHandler();

    assert.strictEqual(initColumnConfig.mock.calls.length, 0);
    assert.strictEqual(loadLists.mock.calls.length, 0);
  });

  it('runs startup orchestration and deferred setup checks', async () => {
    let domReadyHandler = null;
    let fabClickHandler = null;
    const dispatchedEvents = [];
    const fab = {
      addEventListener(eventName, handler) {
        if (eventName === 'click') {
          fabClickHandler = handler;
        }
      },
    };
    const doc = {
      addEventListener(eventName, handler) {
        if (eventName === 'DOMContentLoaded') {
          domReadyHandler = handler;
        }
      },
      getElementById(elementId) {
        if (elementId === 'addAlbumFAB') {
          return fab;
        }
        return null;
      },
      dispatchEvent(event) {
        dispatchedEvents.push(event.type);
      },
    };

    let resolveLoadLists;
    const loadLists = mock.fn(
      () =>
        new Promise((resolve) => {
          resolveLoadLists = resolve;
        })
    );
    const refreshGroupsAndLists = mock.fn(() => Promise.resolve());

    const scheduledTasks = [];
    const schedulePostRenderTask = mock.fn((task, options) => {
      scheduledTasks.push({ task, options });
      return scheduledTasks.length;
    });

    const convertFlashToToast = mock.fn();
    const initColumnConfig = mock.fn();
    const initializeSettingsDrawer = mock.fn();
    const initAboutModal = mock.fn();
    const initializeSidebarCollapse = mock.fn();
    const cleanupLegacyListCache = mock.fn();
    const hydrateSidebarFromCachedNames = mock.fn();
    const initializeContextMenu = mock.fn();
    const initializeAlbumContextMenu = mock.fn();
    const initializeImportConflictHandling = mock.fn();
    const initializeRealtimeSync = mock.fn();
    const initializeFileImportHandlers = mock.fn();
    const checkListSetupStatus = mock.fn(() => Promise.resolve());
    const showToast = mock.fn();
    const recommendationMenuInit = mock.fn();
    const listCrudInit = {
      initializeCategoryContextMenu: mock.fn(),
      initializeCreateList: mock.fn(),
      initializeCreateCollection: mock.fn(),
      initializeRenameList: mock.fn(),
    };
    const importAddAlbumModal = mock.fn(() => Promise.resolve());

    const bootstrap = createAppBootstrap({
      doc,
      win: {
        location: { pathname: '/spotify' },
        CustomEvent: function CustomEvent(type) {
          this.type = type;
        },
      },
      schedulePostRenderTask,
      logger: { warn: mock.fn(), error: mock.fn() },
      convertFlashToToast,
      initColumnConfig,
      loadLists,
      refreshGroupsAndLists,
      initializeSettingsDrawer,
      initAboutModal,
      initializeSidebarCollapse,
      cleanupLegacyListCache,
      hydrateSidebarFromCachedNames,
      getLists: mock.fn(() => ({})),
      updateListNav: mock.fn(),
      initializeContextMenu,
      initializeAlbumContextMenu,
      getRecommendationsModule: () => ({
        initializeRecommendationContextMenu: recommendationMenuInit,
      }),
      getListCrudModule: () => listCrudInit,
      initializeImportConflictHandling,
      initializeRealtimeSync,
      initializeFileImportHandlers,
      checkListSetupStatus,
      showToast,
      importAddAlbumModal,
      getCurrentUser: () => ({ columnVisibility: { rating: true } }),
    });

    bootstrap.initialize();
    assert.strictEqual(typeof domReadyHandler, 'function');

    domReadyHandler();

    assert.strictEqual(convertFlashToToast.mock.calls.length, 1);
    assert.strictEqual(initColumnConfig.mock.calls.length, 1);
    assert.deepStrictEqual(initColumnConfig.mock.calls[0].arguments, [
      { rating: true },
    ]);
    assert.strictEqual(loadLists.mock.calls.length, 1);
    assert.strictEqual(initializeSettingsDrawer.mock.calls.length, 1);
    assert.strictEqual(initAboutModal.mock.calls.length, 1);
    assert.strictEqual(initializeSidebarCollapse.mock.calls.length, 1);
    assert.strictEqual(cleanupLegacyListCache.mock.calls.length, 1);
    assert.strictEqual(hydrateSidebarFromCachedNames.mock.calls.length, 1);
    assert.strictEqual(typeof fabClickHandler, 'function');

    resolveLoadLists();
    await new Promise((resolve) => setImmediate(resolve));

    assert.strictEqual(initializeContextMenu.mock.calls.length, 1);
    assert.strictEqual(initializeAlbumContextMenu.mock.calls.length, 1);
    assert.strictEqual(recommendationMenuInit.mock.calls.length, 1);
    assert.strictEqual(
      listCrudInit.initializeCategoryContextMenu.mock.calls.length,
      1
    );
    assert.strictEqual(listCrudInit.initializeCreateList.mock.calls.length, 1);
    assert.strictEqual(
      listCrudInit.initializeCreateCollection.mock.calls.length,
      1
    );
    assert.strictEqual(listCrudInit.initializeRenameList.mock.calls.length, 1);
    assert.strictEqual(initializeImportConflictHandling.mock.calls.length, 1);
    assert.strictEqual(initializeRealtimeSync.mock.calls.length, 0);
    assert.strictEqual(initializeFileImportHandlers.mock.calls.length, 1);
    assert.strictEqual(schedulePostRenderTask.mock.calls.length, 3);

    scheduledTasks[0].task();
    assert.strictEqual(initializeRealtimeSync.mock.calls.length, 1);

    assert.deepStrictEqual(scheduledTasks[1].options, {
      delayMs: 1000,
      timeoutMs: 3000,
    });
    scheduledTasks[1].task();
    await new Promise((resolve) => setImmediate(resolve));
    assert.strictEqual(checkListSetupStatus.mock.calls.length, 1);
    assert.strictEqual(
      checkListSetupStatus.mock.calls[0].arguments[0].refreshLists,
      refreshGroupsAndLists
    );

    scheduledTasks[2].task();
    assert.deepStrictEqual(dispatchedEvents, ['sushe:first-list-rendered']);

    await fabClickHandler();
    assert.strictEqual(importAddAlbumModal.mock.calls.length, 1);
  });
});
