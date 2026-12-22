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

  it('shows recommendation play submenu with same options', async () => {
    const submenu = createElement();
    const playOption = createElement({ top: 120, right: 0 });
    const contextMenu = createElement({ top: 0, right: 420 });
    contextMenu.classList.remove('hidden');

    const elements = {
      playAlbumSubmenu: submenu,
      playRecommendationOption: playOption,
      recommendationContextMenu: contextMenu,
    };

    globalThis.window = {};
    setCurrentUser({
      spotifyAuth: true,
      tidalAuth: false,
      musicService: 'spotify',
    });

    globalThis.document = {
      getElementById: (id) => elements[id] || null,
    };

    globalThis.fetch = async () => ({
      ok: true,
      json: async () => ({
        devices: [
          {
            id: 'device-1',
            name: 'Kitchen Speaker',
            type: 'Speaker',
            is_active: false,
          },
        ],
      }),
    });

    const playback = createPlayback({
      getListData: () => null,
      getCurrentListId: () => '',
      getContextAlbum: () => ({ index: null, albumId: null }),
      findAlbumByIdentity: () => null,
      playAlbumSafe: () => {},
      showServicePicker: () => Promise.resolve('spotify'),
      getDeviceIcon: () => 'fas fa-speaker',
    });

    await playback.showPlayAlbumSubmenuForAlbum(
      { artist: 'Burial', album: 'Untrue' },
      {
        playOptionId: 'playRecommendationOption',
        contextMenuId: 'recommendationContextMenu',
      }
    );

    assert.ok(submenu.innerHTML.includes('Open in Spotify'));
    assert.ok(submenu.innerHTML.includes('Spotify Connect'));
    assert.ok(submenu.innerHTML.includes('Kitchen Speaker'));
    assert.strictEqual(submenu.style.left, '420px');
    assert.strictEqual(submenu.style.top, '120px');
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
