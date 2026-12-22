const { describe, it, mock } = require('node:test');
const assert = require('node:assert');

// Click a context menu item the way the browser routes it: a click on the
// menu, dispatched by the item's data-action.
const clickMenuAction = (menu, action) =>
  menu.onclick({ target: { closest: () => ({ dataset: { action } }) } });

function createClassList(initial = []) {
  const classes = new Set(initial);
  return {
    add: (...items) => items.forEach((item) => classes.add(item)),
    remove: (...items) => items.forEach((item) => classes.delete(item)),
    contains: (item) => classes.has(item),
  };
}

function createElement(id) {
  return {
    contains: () => true,
    id,
    classList: createClassList(),
    style: {},
    dataset: {},
    innerHTML: '',
    querySelector: () => null,
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ top: 100, right: 380 }),
  };
}

describe('album context menu submenu controller wiring', async () => {
  const { createAlbumContextMenu } =
    await import('../src/js/modules/album-context-menu.js');

  function setup(t, overrides = {}) {
    const ids = [
      'albumContextMenu',
      'playAlbumOption',
      'moveAlbumOption',
      'copyAlbumOption',
      'playAlbumSubmenu',
      'albumMoveSubmenu',
      'albumMoveListsSubmenu',
      'albumCopySubmenu',
      'albumCopyListsSubmenu',
      'addAlbumFAB',
    ];
    const elements = Object.fromEntries(
      ids.map((id) => [id, createElement(id)])
    );
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
    globalThis.document = { getElementById: (id) => elements[id] || null };
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, 'document', previous);
      else delete globalThis.document;
    });

    const initialize = t.mock.fn();
    const hideAll = t.mock.fn();
    const setContextAlbum = t.mock.fn();
    const createContextSubmenuController = t.mock.fn(() => ({
      initialize,
      hideAll,
      destroy() {},
    }));
    const menu = createAlbumContextMenu({
      getLists: () => ({}),
      getCurrentListId: () => 'list-1',
      getCurrentRecommendationsYear: () => null,
      setContextAlbum,
      showPlayAlbumSubmenu() {},
      createContextSubmenuController,
      ...overrides,
    });
    menu.initializeAlbumContextMenu();
    return {
      elements,
      menu,
      createContextSubmenuController,
      initialize,
      hideAll,
      setContextAlbum,
    };
  }

  it('initializes shared submenu controller for album context menu', (t) => {
    const { elements, createContextSubmenuController, initialize } = setup(t);
    assert.strictEqual(createContextSubmenuController.mock.calls.length, 1);
    const config = createContextSubmenuController.mock.calls[0].arguments[0];
    assert.strictEqual(config.contextMenuId, elements.albumContextMenu);
    assert.strictEqual(config.branches.length, 3);
    assert.strictEqual(config.branches[0].triggerId, 'playAlbumOption');
    assert.strictEqual(config.branches[1].triggerId, 'moveAlbumOption');
    assert.strictEqual(config.branches[2].triggerId, 'copyAlbumOption');
    assert.strictEqual(initialize.mock.calls.length, 1);
  });

  for (const action of ['Move', 'Copy']) {
    it(`ignores outdated ${action} lock checks after leaving and reopening`, async (t) => {
      const first = Promise.withResolvers();
      const second = Promise.withResolvers();
      const checks = [first.promise, second.promise];
      const { elements, createContextSubmenuController } = setup(t, {
        getLockedYears: () => checks.shift(),
      });
      const { branches } =
        createContextSubmenuController.mock.calls[0].arguments[0];
      const branch = branches.find(
        ({ triggerId }) => triggerId === action.toLowerCase() + 'AlbumOption'
      );
      const years = elements['album' + action + 'Submenu'];
      const abandoned = branch.onShow();
      branch.onHide();
      const current = branch.onShow();
      first.resolve([]);
      await abandoned;
      assert.ok(years.classList.contains('hidden'));
      second.resolve([]);
      await current;
      assert.ok(!years.classList.contains('hidden'));
    });

    it(`opens the ${action} year submenu and clears highlighting on hide`, async (t) => {
      const { elements, createContextSubmenuController } = setup(t, {
        getLists: () => ({
          'list-1': { name: 'Current', year: 2024 },
          'list-2': { name: 'A & B', year: 2025 },
          locked: { name: 'Locked', year: 2025, isMain: true },
        }),
        isYearLockedSync: (year) => year === 2025,
      });
      const { branches } =
        createContextSubmenuController.mock.calls[0].arguments[0];
      const branch = branches.find(
        ({ triggerId }) => triggerId === action.toLowerCase() + 'AlbumOption'
      );
      const years = elements['album' + action + 'Submenu'];
      const lists = elements['album' + action + 'ListsSubmenu'];
      const button = createElement('year');
      button.dataset.year = '2025';
      const events = {};
      button.addEventListener = (name, fn) => {
        events[name] = fn;
      };
      years.querySelectorAll = () => [button];
      years.querySelector = () => button;

      await branch.onShow();
      assert.match(years.innerHTML, /data-year="2025"/);
      assert.doesNotMatch(years.innerHTML, /data-year="2024"/);
      events.mouseenter();
      assert.strictEqual(lists.classList.contains('hidden'), false);
      assert.match(lists.innerHTML, /A &amp; B/);
      assert.match(
        lists.innerHTML,
        /<button disabled [^>]*data-target-list="locked"/
      );
      assert.ok(button.classList.contains('bg-gray-700'));
      branch.onHide();
      assert.ok(lists.classList.contains('hidden'));
      assert.ok(years.classList.contains('hidden'));
      assert.strictEqual(button.classList.contains('bg-gray-700'), false);
    });
  }

  it('hides submenu controller state during global menu hide', (t) => {
    const { elements, menu, hideAll, setContextAlbum } = setup(t);
    const fab = elements.addAlbumFAB;
    fab.style.display = 'none';
    fab.dataset.hiddenByMenu = 'true';
    menu.hideAllContextMenus();
    assert.strictEqual(fab.style.display, 'flex');
    assert.ok(elements.albumContextMenu.classList.contains('hidden'));
    assert.strictEqual(hideAll.mock.calls.length, 1);
    assert.strictEqual(setContextAlbum.mock.calls.length, 1);
    assert.deepStrictEqual(setContextAlbum.mock.calls[0].arguments, [
      null,
      null,
    ]);
  });

  it('force refreshes only the selected list after a failed removal save', async (t) => {
    const albums = [
      { album_id: 'album-1', album: 'Album One', artist: 'Artist One' },
    ];
    let confirmRemoval;
    const selectList = mock.fn(() => Promise.resolve());

    const { elements } = setup(t, {
      getListData: () => albums,
      getLists: () => ({ 'list-1': { name: 'List One' } }),
      getContextAlbum: () => ({ index: 0, albumId: 'album-1' }),
      findAlbumByIdentity: () => ({ album: albums[0], index: 0 }),
      showConfirmation: (_title, _message, _details, _label, callback) => {
        confirmRemoval = callback;
      },
      showToast: () => {},
      saveList: async () => {
        throw new Error('save failed');
      },
      selectList,
    });
    await clickMenuAction(elements.albumContextMenu, 'remove');
    const consoleError = mock.method(console, 'error', () => {});
    try {
      await confirmRemoval();
    } finally {
      consoleError.mock.restore();
    }

    assert.strictEqual(selectList.mock.calls.length, 1);
    assert.deepStrictEqual(selectList.mock.calls[0].arguments, [
      'list-1',
      { forceRefresh: true },
    ]);
  });
});
