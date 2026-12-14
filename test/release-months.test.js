const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  groupReleases,
  createReleaseLoader,
} = require('../src/js/modules/release-months.js');

function album(album_id, release_date) {
  return { album_id, release_date };
}

test('release months prefer main-list copies and preserve absolute ranks across months', () => {
  const main = [
    album('jan', '2026-01'),
    album('last', '2026-03-30'),
    album('first', '2026-03-01'),
  ];
  const other = [
    album('b', '2026-03-10'),
    { ...main[1], comments: 'duplicate' },
    album('a', '2026-03-05'),
  ];
  const sources = [
    { albums: other, isMain: false },
    { albums: main, isMain: true },
  ];
  const months = groupReleases(2026, sources);
  assert.deepEqual([...months.keys()], [1, 3]);
  const order = (entries) =>
    entries.map(({ album, mainRank }) => [album.album_id, mainRank]);
  assert.deepEqual(order(months.get(3)), [
    ['last', 2],
    ['first', 3],
    ['a', null],
    ['b', null],
  ]);
  assert.equal(months.get(3)[0].album.comments, undefined);
  sources.reverse();
  sources[0].isMain = false;
  sources[1].isMain = true;
  assert.deepEqual(order(groupReleases(2026, sources).get(3)), [
    ['b', 1],
    ['last', 2],
    ['a', 3],
    ['first', null],
  ]);
  assert.equal(main[1].mainRank, undefined);
});

test('only valid releases in the group year appear, respecting date preferences and precision', () => {
  const dates = [
    '2026',
    '2025-03-27',
    '2026-02-29',
    '2026-13',
    '2026-00-01',
    'bad',
    null,
    '04/03/2026',
    '03/2026',
    '2026-03-02',
    '12/25/2026',
  ];
  const sources = [
    {
      albums: dates.map((date, index) => album(String(index), date)),
      isMain: false,
    },
  ];
  const months = groupReleases(2026, sources, 'DD/MM/YYYY');
  assert.deepEqual([...months.keys()], [3, 12]);
  assert.deepEqual(
    months.get(3).map((entry) => entry.album.release_date),
    ['03/2026', '2026-03-02', '04/03/2026']
  );
  assert.deepEqual(
    [...groupReleases(2026, sources, 'MM/DD/YYYY').keys()],
    [3, 4, 12]
  );
});

test('loads only missing lists in the selected group and follows additions, removals and reordering', async () => {
  const main = {
    groupId: 'year',
    isMain: true,
    _data: [album('a', '2026-02-12'), album('b', '2026-02-03')],
  };
  const lists = {
    main,
    other: { _id: 'other', groupId: 'year', count: 1 },
    collection: { _id: 'collection', groupId: 'folder', count: 1 },
    empty: { _id: 'empty', groupId: 'year', count: 0 },
  };
  const requests = [];
  const load = createReleaseLoader({
    getLists: () => lists,
    getCurrentUser: () => ({}),
    apiCall: async (url) => {
      requests.push(url);
      return [album('c', '2026-04-01')];
    },
  });
  const months = await load('year', 2026);
  assert.deepEqual([...months.keys()], [2, 4]);
  assert.deepEqual(requests, ['/api/lists/other']);
  assert.equal(lists.other._data, undefined);
  main._data.reverse();
  lists.other._data = [album('d', '2026-05-01')];
  const updated = await load('year', 2026);
  assert.deepEqual([...updated.keys()], [2, 5]);
  assert.equal(updated.get(2)[0].album.album_id, 'b');
  assert.equal(updated.get(2)[0].mainRank, 1);
});
