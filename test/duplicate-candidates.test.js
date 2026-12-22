const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  buildBlockingBuckets,
  getCandidateIndexes,
} = require('../services/duplicates/candidate-matching');

test('duplicate candidate blocking includes normalized matches only once and never revisits a pair', () => {
  const albums = [
    { artist: 'Björk', album: 'Vespertine' },
    { artist: 'Bjork', album: 'Vespertine' },
    { artist: 'Zebra', album: 'Other' },
  ];
  const buckets = buildBlockingBuckets(albums);
  assert.deepEqual(
    getCandidateIndexes(0, albums[0], buckets, albums.length),
    [1]
  );
  assert.deepEqual(
    getCandidateIndexes(2, albums[2], buckets, albums.length),
    []
  );
});

test('unmatched duplicate candidates use a bounded deterministic fallback', () => {
  const indexes = getCandidateIndexes(
    3,
    { artist: '', album: '' },
    new Map(),
    500
  );
  assert.equal(indexes.length, 200);
  assert.equal(indexes[0], 4);
  assert.equal(indexes.at(-1), 203);
});

test('either normalized initial selects a later candidate in catalog order', () => {
  const albums = [
    { artist: 'The Björk', album: 'Vespertine' },
    { artist: 'Echo', album: 'Velvet' },
    { artist: 'Bjo\u0308rk', album: 'Homogenic' },
    { artist: 'Band', album: 'Vessel' },
    { artist: '星', album: '夜' },
    { artist: '星', album: '雪' },
    { artist: '!!!', album: 'Rain' },
    { artist: 'Echo', album: '???' },
  ];
  const buckets = buildBlockingBuckets(albums);
  const after = (i) =>
    getCandidateIndexes(i, albums[i], buckets, albums.length);

  assert.deepEqual(after(0), [1, 2, 3]);
  assert.deepEqual(after(1), [3, 7]);
  assert.deepEqual(after(4), [5]);
  // An earlier match does not suppress the forward fallback window.
  assert.deepEqual(after(5), [6, 7]);
  // At most one bucket entry per non-empty artist or title.
  assert.equal([...buckets.values()].flat().length, 14);
});
