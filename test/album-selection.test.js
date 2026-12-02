const { describe, it, mock } = require('node:test');
const assert = require('node:assert');

function createClassList() {
  const classes = new Set();
  return {
    toggle: (cls, force) => (force ? classes.add(cls) : classes.delete(cls)),
    contains: (cls) => classes.has(cls),
  };
}

function createRow(index) {
  const attributes = {};
  return {
    dataset: { index: String(index) },
    classList: createClassList(),
    setAttribute: (name, value) => {
      attributes[name] = value;
    },
    removeAttribute: (name) => {
      delete attributes[name];
    },
    attributes,
  };
}

/**
 * Fake click target. `part` says what was clicked inside the row:
 * 'row' (non-interactive area), 'cell' (editable cell), 'link', or outside
 * any row: 'background' (list container), 'sidebar', 'header', or 'menu'
 * (anywhere else, e.g. a context menu or dialog).
 */
const OUTSIDE_ROW_PARTS = ['background', 'sidebar', 'header', 'menu'];
const CLEARING_PARTS = ['background', 'sidebar', 'header'];

function createTarget(row, part = 'row') {
  return {
    closest: (selector) => {
      if (selector.includes('> .album-row')) {
        return OUTSIDE_ROW_PARTS.includes(part) ? null : row;
      }
      if (selector === 'a[href]') return part === 'link' ? {} : null;
      if (selector.includes('#sidebar')) {
        return CLEARING_PARTS.includes(part) ? {} : null;
      }
      if (selector.includes('.country-cell'))
        return part === 'cell' ? {} : null;
      return null;
    },
  };
}

function setup({ albums, enabled = true, modalOpen = false } = {}) {
  const rows = albums.map((_, index) => createRow(index));
  const handlers = {};
  const doc = {
    addEventListener: (type, handler) => {
      handlers[type] = handler;
    },
    removeEventListener: () => {},
    querySelectorAll: () => rows,
    querySelector: () => (modalOpen ? {} : null),
  };
  let currentList = 'list-1';
  const onModifierClick = mock.fn();
  const { createAlbumSelection } = setup.module;
  const selection = createAlbumSelection({
    doc,
    getListData: () => albums,
    getCurrentList: () => currentList,
    isEnabled: () => enabled,
    onModifierClick,
  });
  selection.initialize();

  const click = (index, { part, ...modifiers } = {}) => {
    const event = {
      button: 0,
      target: createTarget(rows[index], part),
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      ...modifiers,
      preventDefault: mock.fn(),
      stopPropagation: mock.fn(),
    };
    handlers.click(event);
    return event;
  };

  return {
    rows,
    handlers,
    selection,
    click,
    onModifierClick,
    switchList: (listId) => {
      currentList = listId;
    },
    selectedIndices: () =>
      rows
        .map((row, index) =>
          row.classList.contains('album-row--selected') ? index : null
        )
        .filter((index) => index !== null),
  };
}

const makeAlbums = (count) =>
  Array.from({ length: count }, (_, i) => ({
    _id: `item-${i}`,
    album: `Album ${i}`,
    artist: 'Artist',
  }));

describe('album-selection', async () => {
  setup.module = await import('../src/js/modules/album-selection.js');

  it('selects a row on a plain click outside its editable cells', () => {
    const ctx = setup({ albums: makeAlbums(3) });
    const event = ctx.click(1);

    assert.deepStrictEqual(ctx.selectedIndices(), [1]);
    assert.strictEqual(ctx.rows[1].attributes['aria-selected'], 'true');
    // A plain click is not consumed: other handlers still see it.
    assert.strictEqual(event.stopPropagation.mock.calls.length, 0);
  });

  it('leaves a plain click on an editable cell to the cell', () => {
    const ctx = setup({ albums: makeAlbums(3) });
    ctx.click(1, { part: 'cell' });

    assert.deepStrictEqual(ctx.selectedIndices(), []);
  });

  it('selects a range with Shift+click from the clicked anchor', () => {
    const ctx = setup({ albums: makeAlbums(5) });
    ctx.click(1);
    ctx.click(3, { shiftKey: true });

    assert.deepStrictEqual(ctx.selectedIndices(), [1, 2, 3]);
  });

  it('toggles rows with Ctrl/Cmd+click and claims the click from the cell', () => {
    const ctx = setup({ albums: makeAlbums(4) });
    ctx.click(0);
    const event = ctx.click(2, { metaKey: true, part: 'cell' });
    ctx.click(3, { ctrlKey: true });
    ctx.click(0, { ctrlKey: true });

    assert.deepStrictEqual(ctx.selectedIndices(), [2, 3]);
    assert.strictEqual(event.preventDefault.mock.calls.length, 1);
    assert.strictEqual(event.stopPropagation.mock.calls.length, 1);
    assert.strictEqual(ctx.onModifierClick.mock.calls.length, 3);
  });

  it('leaves Ctrl+click on a link to the browser (open in new tab)', () => {
    const ctx = setup({ albums: makeAlbums(3) });
    const event = ctx.click(1, { ctrlKey: true, part: 'link' });

    assert.deepStrictEqual(ctx.selectedIndices(), []);
    assert.strictEqual(event.preventDefault.mock.calls.length, 0);
  });

  it('deselects the only selected row when it is clicked again', () => {
    const ctx = setup({ albums: makeAlbums(3) });
    ctx.click(1);
    ctx.click(1);

    assert.deepStrictEqual(ctx.selectedIndices(), []);
  });

  it('narrows a multi-row selection to the clicked selected row', () => {
    const ctx = setup({ albums: makeAlbums(4) });
    ctx.click(0);
    ctx.click(2, { shiftKey: true });
    ctx.click(1);

    assert.deepStrictEqual(ctx.selectedIndices(), [1]);
  });

  for (const part of CLEARING_PARTS) {
    it(`clears on a click in the ${part}`, () => {
      const ctx = setup({ albums: makeAlbums(3) });
      ctx.click(0);
      ctx.click(2, { ctrlKey: true });
      ctx.click(0, { part });

      assert.deepStrictEqual(ctx.selectedIndices(), []);
    });
  }

  it('keeps the selection for clicks elsewhere, such as menus and dialogs', () => {
    const ctx = setup({ albums: makeAlbums(3) });
    ctx.click(0);
    ctx.click(2, { ctrlKey: true });
    ctx.click(0, { part: 'menu' });

    assert.deepStrictEqual(ctx.selectedIndices(), [0, 2]);
  });

  it('clears on Escape unless a dialog is open or a field is being edited', () => {
    const notEditing = { closest: () => null };
    const ctx = setup({ albums: makeAlbums(3) });
    ctx.click(1);
    ctx.handlers.keydown({ key: 'Escape', target: { closest: () => ({}) } });
    assert.deepStrictEqual(ctx.selectedIndices(), [1]);
    ctx.handlers.keydown({ key: 'Escape', target: notEditing });
    assert.deepStrictEqual(ctx.selectedIndices(), []);

    const withModal = setup({ albums: makeAlbums(3), modalOpen: true });
    withModal.click(1);
    withModal.handlers.keydown({ key: 'Escape', target: notEditing });
    assert.deepStrictEqual(withModal.selectedIndices(), [1]);
  });

  it('returns selected albums in list order', () => {
    const albums = makeAlbums(4);
    const ctx = setup({ albums });
    ctx.click(3);
    ctx.click(0, { ctrlKey: true });

    assert.deepStrictEqual(ctx.selection.getSelectedAlbums(), [
      albums[0],
      albums[3],
    ]);
  });

  it('keeps the selection for a right-click inside it, else selects that row', () => {
    const albums = makeAlbums(4);
    const ctx = setup({ albums });
    ctx.click(0);
    ctx.click(2, { shiftKey: true });

    assert.strictEqual(ctx.selection.selectForContextMenu(albums[1]).length, 3);
    assert.deepStrictEqual(ctx.selection.selectForContextMenu(albums[3]), [
      albums[3],
    ]);
    assert.deepStrictEqual(ctx.selectedIndices(), [3]);
  });

  it('follows albums across re-renders and drops removed ones', () => {
    const albums = makeAlbums(3);
    const ctx = setup({ albums });
    ctx.click(0);
    ctx.click(2, { ctrlKey: true });

    // Album 0 removed: rows re-indexed, album 2 is now at index 1.
    albums.splice(0, 1);
    ctx.rows.pop();
    ctx.selection.apply();

    assert.deepStrictEqual(ctx.selectedIndices(), [1]);
    assert.deepStrictEqual(ctx.selection.getSelectedAlbums(), [albums[1]]);
  });

  it('starts over when the list changes', () => {
    const ctx = setup({ albums: makeAlbums(3) });
    ctx.click(1);
    ctx.switchList('list-2');
    ctx.selection.apply();

    assert.deepStrictEqual(ctx.selectedIndices(), []);
  });

  it('does nothing while disabled (mobile, community, recommendations)', () => {
    const ctx = setup({ albums: makeAlbums(3), enabled: false });
    ctx.click(1);
    ctx.click(2, { ctrlKey: true });

    assert.deepStrictEqual(ctx.selectedIndices(), []);
  });
});
