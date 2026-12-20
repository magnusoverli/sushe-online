const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

async function fixture({ cold = false, skip = [] } = {}) {
  const { transferAlbumToList, transferAlbumsToList, createTransferHelpers } =
    await import('../src/js/modules/album-transfer.js');
  const { rememberListRevision, getListRevision } =
    await import('../src/js/modules/list-revisions.js');
  const source = randomUUID(),
    target = randomUUID();
  const albums = ['One', 'Two', 'Three'].map((album) => ({
    album,
    artist: 'Artist',
    _id: `item-${album}`,
    album_id: album,
    list_id: source,
    comments: 'keep',
  }));
  const lists = {
    [source]: { name: 'Source', _data: albums, count: 3 },
    [target]: { name: 'Target', _data: cold ? null : [], count: 0 },
  };
  rememberListRevision(source, '7');
  if (!cold) rememberListRevision(target, '17');
  const deps = {
    getLists: () => lists,
    getCurrentList: () => source,
    getListMetadata: (id) => lists[id],
    getListData: (id) => lists[id]._data,
    setListData: mock.fn((id, items) => {
      lists[id]._data = items;
      lists[id].count = items.length;
    }),
    showToast: mock.fn(),
    displayAlbums: mock.fn(),
    updateListNav: mock.fn(),
    findAlbumByIdentity: mock.fn(),
    showConfirmation: mock.fn(),
    apiCall: mock.fn(async (_url, options) => {
      const { itemIds } = JSON.parse(options.body);
      const inserted = itemIds
        .filter((id) => !skip.includes(id))
        .map((sourceItemId) => ({ sourceItemId, _id: `new-${sourceItemId}` }));
      return {
        inserted,
        targetCount: inserted.length,
        revisions: { [source]: '8', [target]: '18' },
      };
    }),
  };
  return {
    deps,
    lists,
    albums,
    source,
    target,
    getListRevision,
    rememberListRevision,
    single: (mode, options = {}) =>
      transferAlbumToList(deps, {
        index: 0,
        mode,
        targetListId: target,
        ...options,
      }),
    bulk: (mode, selected = albums) =>
      transferAlbumsToList(deps, {
        albums: selected,
        mode,
        targetListId: target,
      }),
    helpers: createTransferHelpers(deps, deps),
  };
}

for (const [label, prepare, message] of [
  ['missing source', (f) => delete f.lists[f.source], /Invalid source/],
  ['missing destination', (f) => delete f.lists[f.target], /Invalid source/],
  [
    'unloaded source',
    (f) => {
      f.lists[f.source]._data = null;
    },
    /not loaded/,
  ],
  [
    'missing album',
    (f) => {
      f.lists[f.source]._data = [];
    },
    /Album not found/,
  ],
  ['unsaved album', (f) => delete f.albums[0]._id, /Reload/],
]) {
  test(`rejects ${label} before transferring`, async () => {
    const f = await fixture();
    prepare(f);
    await assert.rejects(f.single('move'), message);
    assert.equal(f.deps.apiCall.mock.callCount(), 0);
  });
}

for (const mode of ['move', 'copy']) {
  test(`${mode} uses one request with both revisions and new destination identities`, async () => {
    const f = await fixture();
    await f.single(mode);
    const { deps, source, target } = f;
    assert.equal(deps.apiCall.mock.callCount(), 1);
    const [url, options] = deps.apiCall.mock.calls[0].arguments;
    assert.equal(url, `/api/lists/${source}/transfer`);
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['If-Match'], '"7"');
    assert.deepEqual(JSON.parse(options.body), {
      mode,
      targetListId: target,
      targetRevision: '17',
      itemIds: ['item-One'],
    });
    const [copy] = deps.getListData(target);
    assert.equal(copy._id, 'new-item-One');
    assert.equal(copy.comments, 'keep');
    assert.equal(copy.list_id, undefined);
    assert.equal(deps.getListData(source).length, mode === 'move' ? 2 : 3);
    assert.equal(f.getListRevision(source), mode === 'move' ? '8' : '7');
    assert.equal(f.getListRevision(target), '18');
    assert.equal(deps.displayAlbums.mock.callCount(), mode === 'move' ? 1 : 0);
  });

  test(`${mode} keeps both lists intact when the server reports a duplicate`, async () => {
    const f = await fixture({ skip: ['item-One'] });
    await f.single(mode);
    assert.equal(f.deps.setListData.mock.callCount(), 0);
    assert.match(f.deps.showToast.mock.calls[0].arguments[0], /already exists/);
  });

  test(`${mode} leaves both lists untouched on request failure`, async () => {
    const f = await fixture();
    f.deps.apiCall.mock.mockImplementation(async () => {
      throw new Error('conflict');
    });
    await assert.rejects(f.bulk(mode), /conflict/);
    assert.equal(f.deps.setListData.mock.callCount(), 0);
    assert.equal(f.deps.getListData(f.target).length, 0);
    assert.equal(f.deps.getListData(f.source).length, 3);
  });

  test(`${mode} to a cold destination does not download the list`, async () => {
    const f = await fixture({ cold: true });
    await f.bulk(mode);
    assert.equal(f.deps.apiCall.mock.callCount(), 1);
    const [, options] = f.deps.apiCall.mock.calls[0].arguments;
    assert.equal(options.method, 'POST');
    assert.equal(JSON.parse(options.body).targetRevision, undefined);
    assert.equal(f.lists[f.target].count, 3);
    assert.equal(f.deps.getListData(f.target), null);
  });

  for (const cold of [false, true]) {
    test(`${mode} to a ${cold ? 'cold' : 'loaded'} destination refreshes the sidebar counts once`, async () => {
      const f = await fixture({ cold });
      await f.bulk(mode);
      assert.equal(f.lists[f.target].count, 3);
      assert.equal(f.lists[f.source].count, mode === 'move' ? 0 : 3);
      assert.equal(f.deps.updateListNav.mock.callCount(), 1);
    });
  }

  test(`${mode} leaves the sidebar alone when nothing was transferred`, async () => {
    const f = await fixture({ skip: ['item-One'] });
    await f.single(mode);
    assert.equal(f.deps.updateListNav.mock.callCount(), 0);
  });
}

test('resolves an index mismatch by album identity', async () => {
  const f = await fixture();
  f.deps.findAlbumByIdentity.mock.mockImplementation(() => ({
    album: f.albums[1],
  }));
  await f.single('copy', { albumId: 'artist::two::' });
  assert.equal(f.deps.getListData(f.target)[0].album, 'Two');
});

test('uses live entries, preserves selection order and removes only confirmed inserts', async () => {
  const f = await fixture({ skip: ['item-Two'] });
  const old = f.albums
    .toReversed()
    .map((item) => ({ ...item, comments: 'old' }));
  const outcome = await f.bulk('move', old);
  assert.deepEqual(outcome.skipped, [f.albums[1]]);
  assert.deepEqual(f.deps.getListData(f.source), [f.albums[1]]);
  assert.deepEqual(
    f.deps.getListData(f.target).map((i) => i.album),
    ['Three', 'One']
  );
  assert.equal(f.deps.getListData(f.target)[0].comments, 'keep');
  assert.equal(f.deps.apiCall.mock.callCount(), 1);
});

test('does not overwrite newer list data on a late response', async () => {
  const f = await fixture();
  const moving = f.bulk('move');
  f.rememberListRevision(f.source, '10');
  f.lists[f.source]._data = [{ _id: 'remote' }];
  await moving;
  assert.deepEqual(f.deps.getListData(f.source), [{ _id: 'remote' }]);
  assert.equal(f.getListRevision(f.source), '10');
});

for (const duplicate of [false, true]) {
  test(`bulk confirmation reports ${duplicate ? 'all skipped' : 'success'} after commit`, async () => {
    const f = await fixture({
      skip: duplicate ? ['item-One', 'item-Two'] : [],
    });
    const onSuccess = mock.fn();
    f.helpers.showBulkTransferConfirmation(
      'copy',
      f.albums.slice(0, 2),
      f.target,
      { onSuccess }
    );
    const args = f.deps.showConfirmation.mock.calls[0].arguments;
    assert.equal(args[1], 'Copy 2 albums to "Target"?');
    assert.equal(f.deps.apiCall.mock.callCount(), 0);
    await args[4]();
    assert.equal(onSuccess.mock.callCount(), duplicate ? 0 : 1);
    assert.equal(f.deps.getListData(f.target).length, duplicate ? 0 : 2);
  });
}

test('a destination locked after confirmation opens blocks transfers without changing either list', async () => {
  const f = await fixture();
  Object.assign(f.lists[f.source], { year: 2025 });
  Object.assign(f.lists[f.target], { year: 2026, isMain: true });
  let locked = false;
  f.deps.isYearLockedSync = (year) => locked && year === 2026;
  f.helpers.showBulkTransferConfirmation('move', f.albums, f.target);
  const [, message, detail, , confirm] =
    f.deps.showConfirmation.mock.calls[0].arguments;
  assert.match(message, /Target \(2026, main\)/);
  assert.match(detail, /Source \(2025\)/);
  locked = true;
  await confirm();
  await assert.rejects(f.single('copy'), { code: 'YEAR_LOCKED' });
  assert.equal(f.deps.apiCall.mock.callCount(), 0);
  assert.equal(f.deps.setListData.mock.callCount(), 0);
});
