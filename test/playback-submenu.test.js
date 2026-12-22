const { describe, it } = require('node:test');
const assert = require('node:assert');
const { setCurrentUser } = require('../src/js/modules/app-state.js');

function createClassList(initial = []) {
  const classes = new Set(initial);
  return {
    add: (...items) => items.forEach((item) => classes.add(item)),
    remove: (...items) => items.forEach((item) => classes.delete(item)),
    contains: (item) => classes.has(item),
  };
}

function createElement(rect = { top: 0, right: 0 }) {
  return {
    classList: createClassList(['hidden']),
    style: {},
    innerHTML: '',
    dataset: {},
    getBoundingClientRect: () => rect,
    querySelectorAll: () => [],
    addEventListener: () => {},
    contains: () => false,
  };
}

describe('playback submenu', async () => {
  const { createPlayback } = await import('../src/js/modules/playback.js');

  function setup(t, user) {
    const submenu = createElement();
    const playOption = createElement({ top: 120, right: 0 });
    const contextMenu = createElement({ top: 0, right: 420 });
    contextMenu.classList.remove('hidden');

    const elements = {
      playAlbumSubmenu: submenu,
      playAlbumOption: playOption,
      albumContextMenu: contextMenu,
      playRecommendationOption: playOption,
      recommendationContextMenu: contextMenu,
    };
    setCurrentUser(user);
    globalThis.document = { getElementById: (id) => elements[id] || null };
    t.after(() => {
      setCurrentUser(null);
      delete globalThis.document;
    });
    const devices = [
      { id: 'device-1', name: 'Kitchen Speaker', type: 'Speaker' },
    ];
    const fetch = t.mock.method(globalThis, 'fetch', async () =>
      globalThis.Response.json({ devices })
    );
    const playback = createPlayback({ getDeviceIcon: () => 'fas fa-speaker' });
    return { playback, submenu, fetch };
  }

  it('shows the same device options in the recommendation submenu', async (t) => {
    const { playback, submenu } = setup(t, {
      spotifyAuth: true,
      musicService: 'spotify',
    });
    await playback.showPlayAlbumSubmenuForAlbum({
      artist: 'Burial',
      album: 'Untrue',
    });
    assert.match(submenu.innerHTML, /Open in Spotify/);
    assert.match(submenu.innerHTML, /Spotify Connect/);
    assert.match(submenu.innerHTML, /Kitchen Speaker/);
    assert.strictEqual(submenu.style.left, '420px');
    assert.strictEqual(submenu.style.top, '120px');
  });

  for (const [spotifyAuth, tidalAuth, musicService, label] of [
    [true, true, null, 'Open in Spotify'],
    [true, true, 'tidal', 'Open in Tidal'],
    [true, true, 'qobuz', 'Open in Qobuz'],
    [false, true, 'spotify', 'Open in Tidal'],
    [true, false, 'tidal', 'Open in Spotify'],
    [false, false, 'qobuz', 'Open in Qobuz'],
    [false, false, null, 'No music service connected'],
  ]) {
    it(`shows "${label}" with Spotify=${spotifyAuth}, Tidal=${tidalAuth}, preference=${musicService}`, async (t) => {
      const { playback, submenu, fetch } = setup(t, {
        spotifyAuth,
        tidalAuth,
        musicService,
      });
      await playback.showPlayAlbumSubmenu();
      assert.ok(submenu.innerHTML.includes(label));
      const showDevices = label === 'Open in Spotify';
      assert.strictEqual(
        submenu.innerHTML.includes('Spotify Connect'),
        showDevices
      );
      assert.strictEqual(fetch.mock.callCount(), showDevices ? 1 : 0);
    });
  }

  it('ignores a stale device response after switching to Tidal', async (t) => {
    const { playback, submenu, fetch } = setup(t, { spotifyAuth: true });
    const pending = Promise.withResolvers();
    fetch.mock.mockImplementationOnce(() => pending.promise);
    const loading = playback.showPlayAlbumSubmenu();
    assert.match(submenu.innerHTML, /Loading devices/);
    setCurrentUser({
      spotifyAuth: true,
      tidalAuth: true,
      musicService: 'tidal',
    });
    await playback.showPlayAlbumSubmenu();
    pending.resolve(
      globalThis.Response.json({ devices: [{ name: 'Kitchen Speaker' }] })
    );
    await loading;
    assert.match(submenu.innerHTML, /Open in Tidal/);
    assert.doesNotMatch(submenu.innerHTML, /Spotify|Kitchen Speaker/);
  });
});

describe('album availability', () => {
  it('omits unavailable apps and Connect devices without requesting them', async (t) => {
    const { createPlayback } = await import('../src/js/modules/playback.js');
    const { albumService } =
      await import('../src/js/utils/music-service-chooser.js');
    const { buildAlbumActionMenuHtml } =
      await import('../src/js/modules/mobile-ui/album-actions-menu-template.js');
    const submenu = createElement();
    const album = {
      album_id: 'album',
      album: 'Absent',
      artist: 'Artist',
      availability: ['itunes', 'bandcamp'],
    };
    globalThis.window = {};
    globalThis.document = {
      getElementById: (id) =>
        id === 'playAlbumSubmenu' ? submenu : createElement(),
    };
    const fetch = t.mock.method(globalThis, 'fetch');
    const playback = createPlayback({
      getContextAlbum: () => ({ index: 0, albumId: 'id' }),
      findAlbumByIdentity: () => ({ album, index: 0 }),
    });
    for (const service of ['spotify', 'tidal', 'qobuz']) {
      const user = {
        musicService: service,
        spotifyAuth: true,
        tidalAuth: true,
      };
      setCurrentUser(user);
      assert.equal(albumService(user, album), null);
      assert.equal(albumService(user, { availability: [] }), service);
      assert.equal(albumService(user, { availability: [service] }), service);
      await playback.showPlayAlbumSubmenu();
      assert.doesNotMatch(
        submenu.innerHTML,
        /Open in|Spotify Connect|spotify-device/
      );
      await playback.showPlayAlbumSubmenuForAlbum(album);
      assert.doesNotMatch(submenu.innerHTML, /Open in|Spotify Connect/);
    }
    const mobile = buildAlbumActionMenuHtml({ album, hasAnyService: false });
    assert.doesNotMatch(mobile, /play-toggle|open-app|Spotify Connect/);
    assert.equal(fetch.mock.calls.length, 0);
  });
});
