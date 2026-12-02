const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');

describe('app-window-globals module', () => {
  let registerAppWindowGlobals;

  beforeEach(async () => {
    const module = await import('../src/js/modules/app-window-globals.js');
    registerAppWindowGlobals = module.registerAppWindowGlobals;
  });

  it('registers only the browser extension navigation API', () => {
    const existingNavigation = () => {};
    const win = {
      SuSheAppNavigation: { existingNavigation },
    };
    const selectList = () => {};
    const openAlbum = () => {};
    let currentListId = 'list-a';

    registerAppWindowGlobals({
      win,
      selectList,
      openAlbum,
      getCurrentListId: () => currentListId,
      setCurrentListId: (id) => {
        currentListId = id;
      },
    });

    assert.strictEqual(win.selectList, selectList);
    assert.strictEqual(win.SuSheAppNavigation.openAlbum, openAlbum);
    assert.strictEqual(
      win.SuSheAppNavigation.existingNavigation,
      existingNavigation
    );

    assert.strictEqual(win.currentListId, 'list-a');
    win.currentListId = 'list-b';
    assert.strictEqual(currentListId, 'list-b');

    for (const name of [
      'apiCall',
      'saveList',
      'updateListNav',
      'displayAlbums',
      'collapseGroupsForActiveList',
      'showMobileListMenu',
      'selectRecommendations',
    ]) {
      assert.strictEqual(win[name], undefined, name);
    }
  });

  it('no-ops safely when window object is unavailable', () => {
    assert.doesNotThrow(() => {
      registerAppWindowGlobals({ win: null });
    });
  });
});
