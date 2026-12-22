/**
 * Closing a context menu brings back the Add album button only if opening
 * the menu hid it: views without an add button (no list, recommendations)
 * keep it hidden.
 */
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');

function fakeDocument(fab) {
  return {
    getElementById: (id) => (id === 'addAlbumFAB' ? fab : null),
  };
}

describe('context menus and the Add album button', () => {
  let mod;
  let savedDocument;
  let savedRaf;

  beforeEach(async () => {
    mod = await import('../src/js/modules/context-menu.js');
    savedDocument = global.document;
    savedRaf = global.requestAnimationFrame;
    global.requestAnimationFrame = () => 0;
  });

  afterEach(() => {
    global.document = savedDocument;
    global.requestAnimationFrame = savedRaf;
  });

  it('restores a button the menu hid', () => {
    const fab = { style: { display: 'flex' }, dataset: {} };
    global.document = fakeDocument(fab);
    mod.positionContextMenu({ style: {}, classList: { remove() {} } }, 0, 0);
    assert.strictEqual(fab.style.display, 'none');
    mod.hideAllContextMenus();
    assert.strictEqual(fab.style.display, 'flex');
    assert.strictEqual(fab.dataset.hiddenByMenu, undefined);
  });

  it('keeps the button hidden if the list was deselected while the menu was open', () => {
    const fab = { style: { display: 'flex' }, dataset: {} };
    global.document = fakeDocument(fab);
    const menu = { style: {}, classList: { remove() {} } };
    mod.positionContextMenu(menu, 0, 0);
    mod.hideListContextMenus(() => 'selected');
    assert.strictEqual(fab.style.display, 'flex');
    mod.positionContextMenu(menu, 0, 0);
    mod.hideListContextMenus(() => null);
    assert.strictEqual(fab.style.display, 'none');
    assert.strictEqual(fab.dataset.hiddenByMenu, undefined);
  });

  it('leaves a button hidden by its view hidden', () => {
    const fab = { style: { display: 'none' }, dataset: {} };
    global.document = fakeDocument(fab);
    mod.hideAllContextMenus();
    assert.strictEqual(fab.style.display, 'none');
    mod.positionContextMenu({ style: {}, classList: { remove() {} } }, 0, 0);
    mod.hideAllContextMenus();
    assert.strictEqual(fab.style.display, 'none');
  });
});
