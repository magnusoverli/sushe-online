/**
 * Tests for album-transfer.js module
 *
 * Tests the shared transferAlbumToList function for both move and copy modes.
 */

const { describe, it, mock, beforeEach } = require('node:test');
const assert = require('node:assert');

describe('album-transfer module', () => {
  let transferAlbumToList;

  beforeEach(async () => {
    const module = await import('../src/js/modules/album-transfer.js');
    transferAlbumToList = module.transferAlbumToList;
  });

  it('should export transferAlbumToList function', () => {
    assert.strictEqual(typeof transferAlbumToList, 'function');
  });

  describe('move mode', () => {
    it('should throw error for invalid source list', async () => {
      const deps = {
        getCurrentList: mock.fn(() => 'source'),
        getLists: mock.fn(() => ({})),
        getListData: mock.fn(() => null),
        showToast: mock.fn(),
        findAlbumByIdentity: mock.fn(),
      };

      await assert.rejects(
        () =>
          transferAlbumToList(deps, {
            index: 0,
            albumId: 'artist::album::',
            targetListId: 'target',
            mode: 'move',
          }),
        { message: 'Invalid source or target list' }
      );
    });

    it('should throw error when source list data not loaded', async () => {
      const deps = {
        getCurrentList: mock.fn(() => 'source'),
        getLists: mock.fn(() => ({ source: {}, target: {} })),
        getListData: mock.fn(() => null),
        showToast: mock.fn(),
        findAlbumByIdentity: mock.fn(),
      };

      await assert.rejects(
        () =>
          transferAlbumToList(deps, {
            index: 0,
            albumId: 'artist::album::',
            targetListId: 'target',
            mode: 'move',
          }),
        { message: 'Source list data not loaded' }
      );
    });

    it('should throw error when album not found at index', async () => {
      const deps = {
        getCurrentList: mock.fn(() => 'source'),
        getLists: mock.fn(() => ({ source: {}, target: {} })),
        getListData: mock.fn(() => []),
        showToast: mock.fn(),
        findAlbumByIdentity: mock.fn(),
      };

      await assert.rejects(
        () =>
          transferAlbumToList(deps, {
            index: 0,
            albumId: 'artist::album::',
            targetListId: 'target',
            mode: 'move',
          }),
        { message: 'Album not found' }
      );
    });

    it('should remove album from source and add to target', async () => {
      const sourceAlbums = [
        { artist: 'Artist A', album: 'Album 1', release_date: '2020-01-01' },
        { artist: 'Artist B', album: 'Album 2', release_date: '2021-01-01' },
      ];
      const targetAlbums = [];

      const deps = {
        getCurrentList: mock.fn(() => 'source'),
        getLists: mock.fn(() => ({ source: {}, target: {} })),
        getListData: mock.fn((id) => {
          if (id === 'source') return sourceAlbums;
          if (id === 'target') return targetAlbums;
          return null;
        }),
        getListMetadata: mock.fn(() => ({ name: 'Target List' })),
        saveList: mock.fn(() => Promise.resolve()),
        displayAlbums: mock.fn(),
        selectList: mock.fn(),
        showToast: mock.fn(),
        apiCall: mock.fn(),
        findAlbumByIdentity: mock.fn(),
      };

      await transferAlbumToList(deps, {
        index: 0,
        albumId: 'artist a::album 1::2020-01-01',
        targetListId: 'target',
        mode: 'move',
      });

      // Source should have album removed
      assert.strictEqual(sourceAlbums.length, 1);
      assert.strictEqual(sourceAlbums[0].artist, 'Artist B');

      // Target should have album added
      assert.strictEqual(targetAlbums.length, 1);
      assert.strictEqual(targetAlbums[0].artist, 'Artist A');

      // Both lists should be saved
      assert.strictEqual(deps.saveList.mock.calls.length, 2);

      // Current list should be updated incrementally, not reselected/reloaded
      assert.strictEqual(deps.displayAlbums.mock.calls.length, 1);
      assert.deepStrictEqual(
        deps.displayAlbums.mock.calls[0].arguments[0],
        sourceAlbums
      );
      assert.strictEqual(deps.selectList.mock.calls.length, 0);

      // Toast should show "Moved"
      assert.strictEqual(deps.showToast.mock.calls.length, 1);
      assert.ok(deps.showToast.mock.calls[0].arguments[0].includes('Moved'));
    });

    it('should show error toast if album already exists in target', async () => {
      const sourceAlbums = [
        { artist: 'Artist A', album: 'Album 1', release_date: '2020-01-01' },
      ];
      const targetAlbums = [
        { artist: 'Artist A', album: 'Album 1', release_date: '2020-01-01' },
      ];

      const deps = {
        getCurrentList: mock.fn(() => 'source'),
        getLists: mock.fn(() => ({ source: {}, target: {} })),
        getListData: mock.fn((id) => {
          if (id === 'source') return sourceAlbums;
          if (id === 'target') return targetAlbums;
          return null;
        }),
        getListMetadata: mock.fn(() => ({ name: 'Target List' })),
        saveList: mock.fn(() => Promise.resolve()),
        displayAlbums: mock.fn(),
        selectList: mock.fn(),
        showToast: mock.fn(),
        apiCall: mock.fn(),
        findAlbumByIdentity: mock.fn(),
      };

      await transferAlbumToList(deps, {
        index: 0,
        albumId: 'artist a::album 1::2020-01-01',
        targetListId: 'target',
        mode: 'move',
      });

      // Source should NOT have album removed (operation aborted)
      assert.strictEqual(sourceAlbums.length, 1);

      // Toast should show error
      assert.strictEqual(deps.showToast.mock.calls.length, 1);
      assert.strictEqual(deps.showToast.mock.calls[0].arguments[1], 'error');
      assert.ok(
        deps.showToast.mock.calls[0].arguments[0].includes('already exists')
      );

      // Save should not be called
      assert.strictEqual(deps.saveList.mock.calls.length, 0);
    });

    it('should rollback on save failure', async () => {
      const sourceAlbums = [
        { artist: 'Artist A', album: 'Album 1', release_date: '2020-01-01' },
      ];
      const targetAlbums = [];

      const deps = {
        getCurrentList: mock.fn(() => 'source'),
        getLists: mock.fn(() => ({ source: {}, target: {} })),
        getListData: mock.fn((id) => {
          if (id === 'source') return sourceAlbums;
          if (id === 'target') return targetAlbums;
          return null;
        }),
        getListMetadata: mock.fn(() => ({ name: 'Target List' })),
        saveList: mock.fn(() => Promise.reject(new Error('Save failed'))),
        selectList: mock.fn(),
        showToast: mock.fn(),
        apiCall: mock.fn(),
        findAlbumByIdentity: mock.fn(),
      };

      await assert.rejects(
        () =>
          transferAlbumToList(deps, {
            index: 0,
            albumId: 'artist a::album 1::2020-01-01',
            targetListId: 'target',
            mode: 'move',
          }),
        { message: 'Save failed' }
      );

      // Source should have album restored (rollback)
      assert.strictEqual(sourceAlbums.length, 1);
      assert.strictEqual(sourceAlbums[0].artist, 'Artist A');

      // Target should have album removed (rollback)
      assert.strictEqual(targetAlbums.length, 0);
    });
  });

  describe('copy mode', () => {
    it('should keep album in source and add to target', async () => {
      const sourceAlbums = [
        { artist: 'Artist A', album: 'Album 1', release_date: '2020-01-01' },
        { artist: 'Artist B', album: 'Album 2', release_date: '2021-01-01' },
      ];
      const targetAlbums = [];

      const deps = {
        getCurrentList: mock.fn(() => 'source'),
        getLists: mock.fn(() => ({ source: {}, target: {} })),
        getListData: mock.fn((id) => {
          if (id === 'source') return sourceAlbums;
          if (id === 'target') return targetAlbums;
          return null;
        }),
        getListMetadata: mock.fn(() => ({ name: 'Target List' })),
        saveList: mock.fn(() => Promise.resolve()),
        displayAlbums: mock.fn(),
        selectList: mock.fn(),
        showToast: mock.fn(),
        apiCall: mock.fn(),
        findAlbumByIdentity: mock.fn(),
      };

      await transferAlbumToList(deps, {
        index: 0,
        albumId: 'artist a::album 1::2020-01-01',
        targetListId: 'target',
        mode: 'copy',
      });

      // Source should still have both albums (not removed)
      assert.strictEqual(sourceAlbums.length, 2);
      assert.strictEqual(sourceAlbums[0].artist, 'Artist A');

      // Target should have the copied album
      assert.strictEqual(targetAlbums.length, 1);
      assert.strictEqual(targetAlbums[0].artist, 'Artist A');

      // Only target list should be saved (not source)
      assert.strictEqual(deps.saveList.mock.calls.length, 1);
      assert.strictEqual(deps.saveList.mock.calls[0].arguments[0], 'target');

      // Copying does not change the current list, so it should not refresh it
      assert.strictEqual(deps.displayAlbums.mock.calls.length, 0);
      assert.strictEqual(deps.selectList.mock.calls.length, 0);

      // Toast should show "Copied"
      assert.strictEqual(deps.showToast.mock.calls.length, 1);
      assert.ok(deps.showToast.mock.calls[0].arguments[0].includes('Copied'));
    });

    it('should show error toast if album already exists in target', async () => {
      const sourceAlbums = [
        { artist: 'Artist A', album: 'Album 1', release_date: '2020-01-01' },
      ];
      const targetAlbums = [
        { artist: 'Artist A', album: 'Album 1', release_date: '2020-01-01' },
      ];

      const deps = {
        getCurrentList: mock.fn(() => 'source'),
        getLists: mock.fn(() => ({ source: {}, target: {} })),
        getListData: mock.fn((id) => {
          if (id === 'source') return sourceAlbums;
          if (id === 'target') return targetAlbums;
          return null;
        }),
        getListMetadata: mock.fn(() => ({ name: 'Target List' })),
        saveList: mock.fn(() => Promise.resolve()),
        selectList: mock.fn(),
        showToast: mock.fn(),
        apiCall: mock.fn(),
        findAlbumByIdentity: mock.fn(),
      };

      await transferAlbumToList(deps, {
        index: 0,
        albumId: 'artist a::album 1::2020-01-01',
        targetListId: 'target',
        mode: 'copy',
      });

      // Toast should show error
      assert.strictEqual(deps.showToast.mock.calls.length, 1);
      assert.strictEqual(deps.showToast.mock.calls[0].arguments[1], 'error');

      // Save should not be called
      assert.strictEqual(deps.saveList.mock.calls.length, 0);
    });

    it('should rollback target on save failure', async () => {
      const sourceAlbums = [
        { artist: 'Artist A', album: 'Album 1', release_date: '2020-01-01' },
      ];
      const targetAlbums = [];

      const deps = {
        getCurrentList: mock.fn(() => 'source'),
        getLists: mock.fn(() => ({ source: {}, target: {} })),
        getListData: mock.fn((id) => {
          if (id === 'source') return sourceAlbums;
          if (id === 'target') return targetAlbums;
          return null;
        }),
        getListMetadata: mock.fn(() => ({ name: 'Target List' })),
        saveList: mock.fn(() => Promise.reject(new Error('Save failed'))),
        selectList: mock.fn(),
        showToast: mock.fn(),
        apiCall: mock.fn(),
        findAlbumByIdentity: mock.fn(),
      };

      await assert.rejects(
        () =>
          transferAlbumToList(deps, {
            index: 0,
            albumId: 'artist a::album 1::2020-01-01',
            targetListId: 'target',
            mode: 'copy',
          }),
        { message: 'Save failed' }
      );

      // Source should be unchanged (copy doesn't modify source)
      assert.strictEqual(sourceAlbums.length, 1);

      // Target should have album removed (rollback)
      assert.strictEqual(targetAlbums.length, 0);
    });

    it('should use fallback identity lookup when index mismatch', async () => {
      const sourceAlbums = [
        { artist: 'Artist B', album: 'Album 2', release_date: '2021-01-01' },
        { artist: 'Artist A', album: 'Album 1', release_date: '2020-01-01' },
      ];
      const targetAlbums = [];

      const deps = {
        getCurrentList: mock.fn(() => 'source'),
        getLists: mock.fn(() => ({ source: {}, target: {} })),
        getListData: mock.fn((id) => {
          if (id === 'source') return sourceAlbums;
          if (id === 'target') return targetAlbums;
          return null;
        }),
        getListMetadata: mock.fn(() => ({ name: 'Target List' })),
        saveList: mock.fn(() => Promise.resolve()),
        selectList: mock.fn(),
        showToast: mock.fn(),
        apiCall: mock.fn(),
        findAlbumByIdentity: mock.fn(() => ({
          album: sourceAlbums[1],
          index: 1,
        })),
      };

      // Pass index 0 but albumId for album at index 1 (stale index)
      await transferAlbumToList(deps, {
        index: 0,
        albumId: 'artist a::album 1::2020-01-01',
        targetListId: 'target',
        mode: 'copy',
      });

      // Should have used findAlbumByIdentity fallback
      assert.strictEqual(deps.findAlbumByIdentity.mock.calls.length, 1);

      // Target should have the correct album
      assert.strictEqual(targetAlbums.length, 1);
      assert.strictEqual(targetAlbums[0].artist, 'Artist A');
    });

    it('should fetch target list via API if not cached', async () => {
      const sourceAlbums = [
        { artist: 'Artist A', album: 'Album 1', release_date: '2020-01-01' },
      ];
      const fetchedTargetAlbums = [];

      const deps = {
        getCurrentList: mock.fn(() => 'source'),
        getLists: mock.fn(() => ({ source: {}, target: {} })),
        getListData: mock.fn((id) => {
          if (id === 'source') return sourceAlbums;
          if (id === 'target') return null; // Not cached
          return null;
        }),
        setListData: mock.fn(),
        getListMetadata: mock.fn(() => ({ name: 'Target List' })),
        saveList: mock.fn(() => Promise.resolve()),
        selectList: mock.fn(),
        showToast: mock.fn(),
        apiCall: mock.fn(() => Promise.resolve(fetchedTargetAlbums)),
        findAlbumByIdentity: mock.fn(),
      };

      await transferAlbumToList(deps, {
        index: 0,
        albumId: 'artist a::album 1::2020-01-01',
        targetListId: 'target',
        mode: 'copy',
      });

      // Should have called apiCall to fetch target list
      assert.strictEqual(deps.apiCall.mock.calls.length, 1);
      assert.ok(
        deps.apiCall.mock.calls[0].arguments[0].includes('/api/lists/target')
      );

      // Should have called setListData to cache the fetched list
      assert.strictEqual(deps.setListData.mock.calls.length, 1);
    });
  });

  describe('transferAlbumsToList (several albums)', () => {
    let transferAlbumsToList;
    let createTransferHelpers;

    beforeEach(async () => {
      const module = await import('../src/js/modules/album-transfer.js');
      transferAlbumsToList = module.transferAlbumsToList;
      createTransferHelpers = module.createTransferHelpers;
    });

    function createDeps({ sourceAlbums, targetAlbums, saveList }) {
      return {
        getCurrentList: mock.fn(() => 'source'),
        getLists: mock.fn(() => ({ source: {}, target: {} })),
        getListData: mock.fn((id) => {
          if (id === 'source') return sourceAlbums;
          if (id === 'target') return targetAlbums;
          return null;
        }),
        getListMetadata: mock.fn((id) => ({
          name: id === 'target' ? 'Target List' : 'Source List',
        })),
        saveList: saveList || mock.fn(() => Promise.resolve()),
        displayAlbums: mock.fn(),
        showToast: mock.fn(),
        apiCall: mock.fn(),
        findAlbumByIdentity: mock.fn(),
      };
    }

    const album = (id, name) => ({
      _id: `item-${id}`,
      album_id: `album-${id}`,
      artist: 'Artist',
      album: name,
    });

    it('moves several albums with one save per list', async () => {
      const sourceAlbums = [
        album(1, 'One'),
        album(2, 'Two'),
        album(3, 'Three'),
      ];
      const targetAlbums = [];
      const deps = createDeps({ sourceAlbums, targetAlbums });

      const outcome = await transferAlbumsToList(deps, {
        albums: [sourceAlbums[0], sourceAlbums[2]],
        targetListId: 'target',
        mode: 'move',
      });

      assert.deepStrictEqual(
        sourceAlbums.map((item) => item.album),
        ['Two']
      );
      assert.deepStrictEqual(
        targetAlbums.map((item) => item.album),
        ['One', 'Three']
      );
      // Copies in the target never carry the source list item ids.
      assert.ok(targetAlbums.every((item) => item._id === undefined));
      assert.strictEqual(deps.saveList.mock.calls.length, 2);
      assert.strictEqual(deps.saveList.mock.calls[0].arguments[0], 'target');
      assert.strictEqual(deps.saveList.mock.calls[1].arguments[0], 'source');
      assert.strictEqual(outcome.transferred.length, 2);
      assert.strictEqual(
        deps.showToast.mock.calls[0].arguments[0],
        'Moved 2 albums to "Target List"'
      );
    });

    it('acts on the live entries when given albums from an older render', async () => {
      const sourceAlbums = [album(1, 'One'), album(2, 'Two')];
      const targetAlbums = [];
      const deps = createDeps({ sourceAlbums, targetAlbums });

      await transferAlbumsToList(deps, {
        albums: [{ ...sourceAlbums[1] }],
        targetListId: 'target',
        mode: 'move',
      });

      assert.deepStrictEqual(
        sourceAlbums.map((item) => item.album),
        ['One']
      );
    });

    it('skips albums already in the target and keeps them in the source', async () => {
      const sourceAlbums = [album(1, 'One'), album(2, 'Two')];
      const targetAlbums = [{ artist: 'Artist', album: 'Two' }];
      const deps = createDeps({ sourceAlbums, targetAlbums });

      const outcome = await transferAlbumsToList(deps, {
        albums: [...sourceAlbums],
        targetListId: 'target',
        mode: 'move',
      });

      assert.deepStrictEqual(
        sourceAlbums.map((item) => item.album),
        ['Two']
      );
      assert.strictEqual(outcome.skipped.length, 1);
      assert.strictEqual(
        deps.showToast.mock.calls[0].arguments[0],
        'Moved "One" to "Target List" (1 album already in "Target List" was skipped)'
      );
    });

    it('reports an error and saves nothing when every album is already there', async () => {
      const sourceAlbums = [album(1, 'One'), album(2, 'Two')];
      const targetAlbums = [
        { artist: 'Artist', album: 'One' },
        { artist: 'Artist', album: 'Two' },
      ];
      const deps = createDeps({ sourceAlbums, targetAlbums });

      await transferAlbumsToList(deps, {
        albums: [...sourceAlbums],
        targetListId: 'target',
        mode: 'copy',
      });

      assert.strictEqual(deps.saveList.mock.calls.length, 0);
      assert.deepStrictEqual(deps.showToast.mock.calls[0].arguments, [
        'All 2 albums already exist in "Target List"',
        'error',
      ]);
    });

    it('keeps albums the server reported as duplicates in the source', async () => {
      const sourceAlbums = [album(1, 'One'), album(2, 'Two')];
      const targetAlbums = [];
      const saveList = mock.fn((listId) =>
        Promise.resolve(
          listId === 'target'
            ? {
                duplicates: [
                  { album_id: 'album-2', artist: 'Artist', album: 'Two' },
                ],
              }
            : {}
        )
      );
      const deps = createDeps({ sourceAlbums, targetAlbums, saveList });

      await transferAlbumsToList(deps, {
        albums: [...sourceAlbums],
        targetListId: 'target',
        mode: 'move',
      });

      assert.deepStrictEqual(
        sourceAlbums.map((item) => item.album),
        ['Two']
      );
    });

    it('restores every removed album when the source save fails', async () => {
      const sourceAlbums = [
        album(1, 'One'),
        album(2, 'Two'),
        album(3, 'Three'),
      ];
      const targetAlbums = [];
      const saveList = mock.fn((listId) =>
        listId === 'source'
          ? Promise.reject(new Error('Source save failed'))
          : Promise.resolve()
      );
      const deps = createDeps({ sourceAlbums, targetAlbums, saveList });
      const consoleError = mock.method(console, 'error', () => {});

      try {
        await assert.rejects(
          () =>
            transferAlbumsToList(deps, {
              albums: [sourceAlbums[0], sourceAlbums[2]],
              targetListId: 'target',
              mode: 'move',
            }),
          { message: 'Source save failed' }
        );
      } finally {
        consoleError.mock.restore();
      }

      // The target write is durable, so the albums are now in both lists.
      assert.deepStrictEqual(
        sourceAlbums.map((item) => item.album),
        ['One', 'Two', 'Three']
      );
      assert.strictEqual(targetAlbums.length, 2);
    });

    it('confirms a bulk transfer and reports success', async () => {
      const sourceAlbums = [album(1, 'One'), album(2, 'Two')];
      const targetAlbums = [];
      const deps = createDeps({ sourceAlbums, targetAlbums });
      let confirm;
      const showConfirmation = mock.fn((...args) => {
        confirm = args[4];
      });
      const onSuccess = mock.fn();
      const helpers = createTransferHelpers(deps, {
        showConfirmation,
        showToast: deps.showToast,
        findAlbumByIdentity: deps.findAlbumByIdentity,
        getCurrentList: deps.getCurrentList,
        getListMetadata: deps.getListMetadata,
      });

      helpers.showBulkTransferConfirmation(
        'copy',
        [...sourceAlbums],
        'target',
        { onSuccess }
      );

      assert.deepStrictEqual(
        showConfirmation.mock.calls[0].arguments.slice(0, 4),
        [
          'Copy Albums',
          'Copy 2 albums to "Target List"?',
          'This will add them to "Target List" while keeping them in "Source List".',
          'Copy',
        ]
      );
      await confirm();
      assert.strictEqual(targetAlbums.length, 2);
      assert.strictEqual(onSuccess.mock.calls.length, 1);
    });
  });
});
