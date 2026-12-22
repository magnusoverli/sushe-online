const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');

describe('list-data-normalization module', () => {
  let normalizeAlbumRecords;
  let createDefaultListEntry;
  let normalizeListsMap;

  beforeEach(async () => {
    const module = await import('../src/js/modules/list-data-normalization.js');
    normalizeAlbumRecords = module.normalizeAlbumRecords;
    createDefaultListEntry = module.createDefaultListEntry;
    normalizeListsMap = module.normalizeListsMap;
  });

  it('leaves legacy album fields unchanged when adapters are removed', () => {
    const legacyAlbum = {
      albumId: 'abc',
      comment: 'legacy comment',
      genre: 'Rock',
      track_pick: 'Song 1',
      track_picks: { secondary: 'Song 2' },
    };

    const albums = [Object.freeze(legacyAlbum)];
    const entry = createDefaultListEntry('legacy', albums);
    assert.strictEqual(entry._data, albums);
    assert.strictEqual(entry._data[0], legacyAlbum);
  });

  it('returns original album array reference when no normalization is needed', () => {
    const albums = [{ album_id: 'a1', comments: 'ok', primary_track: 'p1' }];

    const normalized = normalizeAlbumRecords(albums);

    assert.strictEqual(normalized, albums);
  });

  it('uses a fresh empty array for each missing or malformed album collection', () => {
    for (const albums of [undefined, null, 'albums', { length: 2 }]) {
      const entry = createDefaultListEntry('list-1', albums);
      assert.strictEqual(entry.count, 0);
      assert.deepStrictEqual(entry._data, []);
      assert.notStrictEqual(entry._data, normalizeAlbumRecords(albums));
    }
  });

  it('creates default list entry with canonical data', () => {
    const entry = createDefaultListEntry('list-1', [
      { album_id: 'a1', comments: 'x', genre_1: 'Jazz' },
    ]);

    assert.strictEqual(entry._id, 'list-1');
    assert.strictEqual(entry.name, 'Unknown');
    assert.strictEqual(entry.count, 1);
    assert.strictEqual(entry._data[0].album_id, 'a1');
    assert.strictEqual(entry._data[0].comments, 'x');
    assert.strictEqual(entry._data[0].genre_1, 'Jazz');
  });

  it('normalizes canonical list map entries and skips legacy array entries', () => {
    const input = {
      'list-1': [{ albumId: 'a1' }],
      'list-2': {
        _id: 'list-2',
        _data: [{ album_id: 'a2', comments: 'hello' }],
      },
      missing: null,
      invalid: 'not an entry',
      unloaded: { _id: 'unloaded', _data: null },
    };

    const normalized = normalizeListsMap(input);

    assert.notStrictEqual(normalized, input);
    assert.deepStrictEqual(Object.keys(normalized), ['list-2', 'unloaded']);
    assert.strictEqual(normalized.unloaded, input.unloaded);
    assert.strictEqual(normalized['list-2'], input['list-2']);
    assert.strictEqual(normalized['list-2']._data[0].album_id, 'a2');
    assert.strictEqual(normalized['list-2']._data[0].comments, 'hello');
  });
});
