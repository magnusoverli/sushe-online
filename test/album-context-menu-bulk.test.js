const { describe, it, mock, beforeEach } = require('node:test');
const assert = require('node:assert');
const { setCurrentUser } = require('../src/js/modules/app-state.js');

// Click a context menu item the way the browser routes it: a click on the
// menu, dispatched by the item's data-action.
const clickMenuAction = (menu, action) =>
  menu.onclick({ target: { closest: () => ({ dataset: { action } }) } });

function createClassList(initial = []) {
  const classes = new Set(initial);
  return {
    add: (...items) => items.forEach((item) => classes.add(item)),
    remove: (...items) => items.forEach((item) => classes.delete(item)),
    toggle: (item, force) => {
      const on = force === undefined ? !classes.has(item) : force;
      if (on) classes.add(item);
      else classes.delete(item);
    },
    contains: (item) => classes.has(item),
  };
}

function createElement(id) {
  const attributes = {};
  return {
    contains: () => true,
    id,
    classList: createClassList(['hidden']),
    style: {},
    innerHTML: '',
    textContent: '',
    title: '',
    attributes,
    setAttribute: (name, value) => {
      attributes[name] = value;
    },
    removeAttribute: (name) => {
      delete attributes[name];
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ top: 0, right: 0, width: 0, height: 0 }),
  };
}

const MENU_ELEMENT_IDS = [
  'albumContextMenu',
  'albumContextMenuHeader',
  'editAlbumOption',
  'playAlbumOption',
  'moveAlbumOption',
  'copyAlbumOption',
  'disqualifyAlbumOption',
  'disqualifyAlbumText',
  'recommendAlbumOption',
  'adminMenuDivider',
  'reidentifyAlbumOption',
  'regenerateSummaryOption',
  'removeAlbumOption',
];

const album = (id) => ({
  _id: `item-${id}`,
  album_id: `album-${id}`,
  artist: 'Artist',
  album: `Album ${id}`,
});

describe('album context menu with a multi-row selection', async () => {
  const { createAlbumContextMenu } =
    await import('../src/js/modules/album-context-menu.js');

  let elements;
  beforeEach(() => {
    elements = Object.fromEntries(
      MENU_ELEMENT_IDS.map((id) => [id, createElement(id)])
    );
    globalThis.document = { getElementById: (id) => elements[id] || null };
    globalThis.window = { innerWidth: 1600, innerHeight: 900 };
    setCurrentUser({});
    globalThis.requestAnimationFrame = () => {};
  });

  function createModule({ albums, selected, listMeta = {}, locked = false }) {
    const deps = {
      getListData: () => albums,
      getLists: () => ({ 'list-1': { name: 'List One', ...listMeta } }),
      getCurrentListId: () => 'list-1',
      getCurrentRecommendationsYear: () => null,
      getContextAlbum: () => ({ index: null, albumId: null }),
      setContextAlbum: mock.fn(),
      getTrackAbortController: () => null,
      setTrackAbortController: () => {},
      findAlbumByIdentity: () => null,
      showConfirmation: mock.fn(),
      showToast: mock.fn(),
      saveList: mock.fn(() => Promise.resolve()),
      selectList: mock.fn(() => Promise.resolve()),
      displayAlbums: mock.fn(),
      isYearLockedSync: () => locked,
      selectAlbumsForContextMenu: () => selected,
      clearAlbumSelection: mock.fn(),
      createContextSubmenuController: () => ({
        initialize: () => {},
        hideAll: () => {},
        destroy: () => {},
      }),
    };
    const module = createAlbumContextMenu(deps);
    module.initializeAlbumContextMenu();
    return { module, deps };
  }

  const isHidden = (id) => elements[id].classList.contains('hidden');

  it('offers only move, copy and remove, under a count header', () => {
    const albums = [album(1), album(2), album(3)];
    const { module } = createModule({ albums, selected: albums });

    module.showAlbumContextMenu({ album: albums[0], index: 0, x: 5, y: 5 });

    assert.strictEqual(isHidden('albumContextMenu'), false);
    assert.strictEqual(isHidden('albumContextMenuHeader'), false);
    assert.strictEqual(
      elements.albumContextMenuHeader.textContent,
      '3 albums selected'
    );
    ['editAlbumOption', 'playAlbumOption', 'recommendAlbumOption'].forEach(
      (id) => assert.strictEqual(isHidden(id), true, id)
    );
  });

  it('keeps the single-album menu for one selected album', () => {
    const albums = [album(1), album(2)];
    const { module, deps } = createModule({ albums, selected: [albums[1]] });

    module.showAlbumContextMenu({ album: albums[1], index: 1, x: 5, y: 5 });

    assert.strictEqual(isHidden('albumContextMenuHeader'), true);
    assert.strictEqual(isHidden('editAlbumOption'), false);
    assert.strictEqual(isHidden('playAlbumOption'), false);
    assert.deepStrictEqual(deps.setContextAlbum.mock.calls[0].arguments, [
      1,
      'artist::album 2::',
    ]);
  });

  it('removes every selected album in one save, then clears the selection', async () => {
    const albums = [album(1), album(2), album(3)];
    const selected = [albums[0], albums[2]];
    const { module, deps } = createModule({ albums, selected });

    module.showAlbumContextMenu({ album: albums[0], index: 0, x: 5, y: 5 });
    await clickMenuAction(elements.albumContextMenu, 'remove');

    const [title, message, , label, confirm] =
      deps.showConfirmation.mock.calls[0].arguments;
    assert.strictEqual(title, 'Remove Albums');
    assert.strictEqual(message, 'Remove 2 albums?');
    assert.strictEqual(label, 'Remove');

    await confirm();

    assert.strictEqual(deps.saveList.mock.calls.length, 1);
    assert.deepStrictEqual(deps.saveList.mock.calls[0].arguments, [
      'list-1',
      [albums[1]],
    ]);
    assert.strictEqual(
      deps.showToast.mock.calls[0].arguments[0],
      'Removed 2 albums from the list'
    );
    assert.strictEqual(deps.clearAlbumSelection.mock.calls.length, 1);
  });

  it('marks move and remove unavailable on a locked list and blocks removal', async () => {
    const albums = [album(1), album(2)];
    const { module, deps } = createModule({
      albums,
      selected: albums,
      listMeta: { isMain: true, year: 2024 },
      locked: true,
    });

    module.showAlbumContextMenu({ album: albums[0], index: 0, x: 5, y: 5 });

    assert.strictEqual(
      elements.moveAlbumOption.attributes['aria-disabled'],
      'true'
    );
    assert.strictEqual(
      elements.removeAlbumOption.attributes['aria-disabled'],
      'true'
    );
    assert.strictEqual(
      elements.copyAlbumOption.attributes['aria-disabled'],
      undefined
    );

    await clickMenuAction(elements.albumContextMenu, 'remove');

    assert.strictEqual(deps.showConfirmation.mock.calls.length, 0);
    assert.deepStrictEqual(deps.showToast.mock.calls[0].arguments, [
      'Main list for 2024 is locked',
      'error',
    ]);
  });
});
