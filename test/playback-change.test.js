const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');

describe('playback change detail', () => {
  let module;

  beforeEach(async () => {
    module = await import('../src/js/utils/playback-change.js');
  });

  const state = (overrides = {}) => ({
    is_playing: true,
    item: {
      id: 'track-1',
      name: 'Solitude',
      album: { id: 'album-1', name: 'Master of Reality' },
      artists: [{ name: 'Black Sabbath' }],
    },
    ...overrides,
  });

  it('reports the album, the track and whether it plays', () => {
    assert.deepStrictEqual(module.buildPlaybackChangeDetail(state()), {
      spotifyAlbumId: 'album-1',
      albumName: 'Master of Reality',
      artistName: 'Black Sabbath',
      trackId: 'track-1',
      trackName: 'Solitude',
      isPlaying: true,
      hasPlayback: true,
    });
    assert.strictEqual(
      module.buildPlaybackChangeDetail(null).hasPlayback,
      false
    );
  });

  it('changes its key on a new track or play/pause, not on progress', () => {
    const key = (s) =>
      module.playbackChangeKey(module.buildPlaybackChangeDetail(s));
    const base = key(state());
    assert.strictEqual(key({ ...state(), progress_ms: 5000 }), base);
    assert.notStrictEqual(key(state({ is_playing: false })), base);
    assert.notStrictEqual(
      key(state({ item: { ...state().item, id: 'track-2' } })),
      base
    );
    assert.strictEqual(key(null), '');
  });
});
