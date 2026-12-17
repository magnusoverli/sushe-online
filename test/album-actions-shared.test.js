/**
 * The album actions shared by the desktop context menu and the mobile
 * action sheet (album-context-menu.js runAlbumAction).
 */
const { describe, it, mock } = require('node:test');
const assert = require('node:assert');

describe('shared album actions', async () => {
  const { createAlbumContextMenu } =
    await import('../src/js/modules/album-context-menu.js');

  const albums = [
    { album_id: 'a1', artist: 'Artist', album: 'First' },
    { album_id: 'a2', artist: 'Artist', album: 'Second' },
  ];

  function build(overrides = {}) {
    const deps = {
      getListData: () => albums,
      getLists: () => ({ 'list-1': { name: 'List', year: 2024 } }),
      getListMetadata: () => ({ year: 2024 }),
      getCurrentListId: () => 'list-1',
      getContextAlbum: () => ({ index: null, albumId: null }),
      setContextAlbum: mock.fn(),
      findAlbumByIdentity: mock.fn(() => null),
      showMobileEditForm: mock.fn(),
      showMobileEditFormSafe: mock.fn(),
      showToast: mock.fn(),
      getRecommendationsModule: () => ({ recommendAlbum: mock.fn() }),
      isYearLockedSync: () => false,
      ...overrides,
    };
    return { deps, module: createAlbumContextMenu(deps) };
  }

  it('edits the album at the given index', () => {
    const { deps, module } = build();
    module.runAlbumAction('edit', { index: 1, albumId: null });
    assert.deepStrictEqual(
      deps.showMobileEditForm.mock.calls[0].arguments,
      [1]
    );
  });

  it('blocks a stale edit action after the main list is locked', () => {
    const { deps, module } = build({
      getLists: () => ({ 'list-1': { year: 2024, isMain: true } }),
      isYearLockedSync: () => true,
    });
    module.runAlbumAction('edit', { index: 0, albumId: null });
    assert.strictEqual(deps.showMobileEditForm.mock.calls.length, 0);
    assert.match(deps.showToast.mock.calls[0].arguments[0], /locked/);
  });

  it('falls back to the identity when the index is stale', () => {
    const { deps, module } = build({
      findAlbumByIdentity: mock.fn(() => ({ album: albums[0], index: 0 })),
    });
    module.runAlbumAction('edit', { index: 1, albumId: 'artist::first::' });
    assert.deepStrictEqual(
      deps.showMobileEditForm.mock.calls[0].arguments,
      [0]
    );
  });

  it('recommends with the list year and reports lists without one', async () => {
    const recommendAlbum = mock.fn();
    const { module } = build({
      getRecommendationsModule: () => ({ recommendAlbum }),
    });
    await module.runAlbumAction('recommend', { index: 0, albumId: null });
    assert.deepStrictEqual(recommendAlbum.mock.calls[0].arguments, [
      albums[0],
      2024,
    ]);

    const noYear = build({ getLists: () => ({ 'list-1': {} }) });
    await noYear.module.runAlbumAction('recommend', {
      index: 0,
      albumId: null,
    });
    assert.deepStrictEqual(noYear.deps.showToast.mock.calls[0].arguments, [
      'Cannot recommend from a list without a year',
      'error',
    ]);
  });

  it('asks before removing the target album', () => {
    const showConfirmation = mock.fn();
    const { module } = build({ showConfirmation });
    module.runAlbumAction('remove', { index: 1, albumId: null });
    assert.strictEqual(showConfirmation.mock.calls.length, 1);
  });

  it('rejects unknown actions', () => {
    const { module } = build();
    assert.throws(
      () => module.runAlbumAction('nope', { index: 0, albumId: null }),
      /Unknown album action/
    );
  });
});
