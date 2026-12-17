const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');

function makeAlbum(i, overrides = {}) {
  return {
    _id: `id-${i}`,
    artist: `Artist ${i}`,
    album: `Album ${i}`,
    release_date: '2024-01-01',
    country: 'Norway',
    genre_1: 'Black Metal',
    genre_2: '',
    comments: '',
    comments_2: '',
    primary_track: '3',
    secondary_track: '7',
    ...overrides,
  };
}

describe('album-display incremental update detector', () => {
  let detectUpdateType;
  let albumMutableFingerprint;

  beforeEach(async () => {
    const module =
      await import('../src/js/modules/album-display/incremental-update-detector.js');
    detectUpdateType = module.detectUpdateType;
    const shared = await import('../src/js/modules/album-display-shared.js');
    albumMutableFingerprint = shared.albumMutableFingerprint;
  });

  it('returns FULL_REBUILD when incremental updates are disabled', () => {
    const result = detectUpdateType([], [], { incrementalEnabled: false });
    assert.strictEqual(result, 'FULL_REBUILD');
  });

  it('detects a single add operation', () => {
    const newAlbums = [
      {
        _id: 'id-1',
        artist: 'Artist A',
        album: 'Album A',
        release_date: '2020-01-01',
      },
      {
        _id: 'id-2',
        artist: 'Artist B',
        album: 'Album B',
        release_date: '2021-01-01',
      },
    ];

    const result = detectUpdateType(
      [albumMutableFingerprint(newAlbums[0])],
      newAlbums
    );

    assert.deepStrictEqual(result, {
      type: 'SINGLE_ADD',
      album: newAlbums[1],
      index: 1,
    });
  });

  it('detects a single remove operation', () => {
    const newAlbums = [
      {
        _id: 'id-2',
        artist: 'Artist B',
        album: 'Album B',
        release_date: '2021-01-01',
      },
    ];

    const result = detectUpdateType(
      [makeAlbum(1), ...newAlbums].map(albumMutableFingerprint),
      newAlbums
    );

    assert.deepStrictEqual(result, { type: 'SINGLE_REMOVE', index: 0 });
  });

  it('detects position-only updates', () => {
    const newAlbums = [
      {
        _id: 'id-2',
        artist: 'Artist B',
        album: 'Album B',
        release_date: '2021-01-01',
      },
      {
        _id: 'id-1',
        artist: 'Artist A',
        album: 'Album A',
        release_date: '2020-01-01',
      },
    ];

    const result = detectUpdateType(
      newAlbums.map(albumMutableFingerprint).reverse(),
      newAlbums
    );

    assert.strictEqual(result, 'POSITION_UPDATE');
  });

  // Regression tests: the stored fingerprints and the comparison both use
  // albumMutableFingerprint, so a single-field edit on a large list must
  // classify as an incremental update, never FULL_REBUILD.
  it('returns FIELD_UPDATE for a one-field change on a 50-album list', () => {
    const oldAlbums = Array.from({ length: 50 }, (_, i) => makeAlbum(i));
    const oldFingerprints = oldAlbums.map(albumMutableFingerprint);
    const newAlbums = oldAlbums.map((album, i) =>
      i === 25 ? { ...album, genre_1: 'Doom Metal' } : album
    );

    const result = detectUpdateType(oldFingerprints, newAlbums);

    assert.strictEqual(result, 'FIELD_UPDATE');
  });

  it('allows bulk same-order field updates during hydration', () => {
    const oldAlbums = Array.from({ length: 50 }, (_, i) => makeAlbum(i));
    const oldFingerprints = oldAlbums.map(albumMutableFingerprint);
    const newAlbums = oldAlbums.map((album, i) => ({
      ...album,
      summary: `Summary ${i}`,
    }));

    const result = detectUpdateType(oldFingerprints, newAlbums, {
      allowBulkFieldUpdate: true,
    });

    assert.strictEqual(result, 'FIELD_UPDATE');
  });

  it('detects disqualification changes as an incremental field update', () => {
    const oldAlbums = [makeAlbum(1)];
    const newAlbums = [
      makeAlbum(1, {
        is_disqualified: true,
        disqualification_reason: 'Outside the eligibility window',
      }),
    ];

    assert.strictEqual(
      detectUpdateType(oldAlbums.map(albumMutableFingerprint), newAlbums),
      'FIELD_UPDATE'
    );
  });

  it('returns SINGLE_ADD for one album appended to a 50-album list', () => {
    const oldAlbums = Array.from({ length: 50 }, (_, i) => makeAlbum(i));
    const oldFingerprints = oldAlbums.map(albumMutableFingerprint);
    const newAlbums = [...oldAlbums, makeAlbum(50)];

    const result = detectUpdateType(oldFingerprints, newAlbums);

    assert.deepStrictEqual(result, {
      type: 'SINGLE_ADD',
      album: newAlbums[50],
      index: 50,
    });
  });

  it('does not lose edits batched with an insertion, removal or reorder', () => {
    const original = [makeAlbum(1), makeAlbum(2), makeAlbum(3)];
    const edited = makeAlbum(2, { comments: 'Edited' });
    const before = original.map(albumMutableFingerprint);
    for (const next of [
      [makeAlbum(4), original[0], edited, original[2]],
      [original[0], edited],
      [original[2], edited, original[0]],
    ]) {
      assert.strictEqual(detectUpdateType(before, next), 'FULL_REBUILD');
    }
  });

  it('distinguishes field boundaries, track numbers and same-size replacement covers', () => {
    const before = makeAlbum(1, {
      comments: 'a|b',
      comments_2: 'c',
      tracks: [{ name: 'Intro', position: 1 }],
      cover_image: 'AAAA',
    });
    for (const edit of [
      { comments: 'a', comments_2: 'b|c' },
      { tracks: [{ name: 'Intro', position: 2 }] },
      { cover_image: 'BBBB' },
    ]) {
      assert.strictEqual(
        detectUpdateType(
          [albumMutableFingerprint(before)],
          [{ ...before, ...edit }]
        ),
        'FIELD_UPDATE'
      );
    }
  });

  it('reports zero changes for identical 50-album data', () => {
    const oldAlbums = Array.from({ length: 50 }, (_, i) => makeAlbum(i));
    const oldFingerprints = oldAlbums.map(albumMutableFingerprint);
    const newAlbums = oldAlbums.map((album) => ({ ...album }));

    const result = detectUpdateType(oldFingerprints, newAlbums);

    assert.strictEqual(result, 'NO_CHANGE');
  });
});
