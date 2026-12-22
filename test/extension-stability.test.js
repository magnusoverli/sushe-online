const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../browser-extension/extension-constants');
require('../browser-extension/shared-utils');
require('../browser-extension/album-identity-service');
require('../browser-extension/album-api-service');
require('../browser-extension/rym-album-extractor');

test('album names preserve meaningful numbers and Unicode matching identities', () => {
  const identity = globalThis.AlbumIdentity;
  assert.equal(identity.cleanName('blink-182'), 'Blink 182');
  assert.equal(identity.cleanName('apokalyps-1618'), 'Apokalyps 1618');
  assert.equal(
    identity.getAlbumKey({ artist: '東京', album: '音楽' }),
    '東京::音楽'
  );
  assert.notEqual(
    identity.getAlbumKey({ artist: '東京', album: '音楽' }),
    identity.getAlbumKey({ artist: '大阪', album: '音楽' })
  );
});

test('the Namu RYM album URL is a supported album release', () => {
  const url =
    'https://rateyourmusic.com/release/album/namu/wretched-spawns-of-iniquitous-orders/';
  assert.deepEqual(globalThis.AlbumIdentity.getAlbumIdentityFromUrl(url), {
    artist: 'Namu',
    album: 'Wretched Spawns Of Iniquitous Orders',
    albumUrl: url,
    canonicalPath: '/release/album/namu/wretched-spawns-of-iniquitous-orders/',
  });
});

test('a RYM cover image linking to its own buy page retains the album identity', () => {
  const identity = globalThis.AlbumIdentity;
  const pageUrl =
    'https://rateyourmusic.com/release/album/namu/wretched-spawns-of-iniquitous-orders/';
  const context = {
    pageUrl,
    linkUrl: `${pageUrl}buy/`,
    srcUrl: 'https://cdn.sonemic.net/i/600/namu-cover.png',
    mediaType: 'image',
  };
  assert.equal(identity.getAlbumIdentityFromUrl(context.linkUrl), null);
  assert.deepEqual(
    identity.getContextAlbumIdentity(context),
    identity.getAlbumIdentityFromUrl(pageUrl)
  );
  for (const overrides of [
    { mediaType: 'link' },
    { srcUrl: undefined },
    { pageUrl: pageUrl.replace('namu', 'different-artist') },
    { linkUrl: context.linkUrl.replace('namu', 'different-artist') },
    { linkUrl: `${pageUrl}buy/more/` },
    { linkUrl: `${pageUrl.replace('/album/', '/ep/')}buy/` },
    { linkUrl: context.linkUrl.replace('rateyourmusic.com', 'evil.test') },
  ]) {
    assert.throws(
      () => identity.getContextAlbumIdentity({ ...context, ...overrides }),
      /Only album releases/
    );
  }
});

test('MusicBrainz search preserves query delimiters and rejects mismatched or ambiguous releases', async () => {
  let url;
  let releases = [
    {
      id: 'correct',
      title: 'Bookends',
      'artist-credit': [{ name: 'Simon & Garfunkel' }],
    },
  ];
  const api = globalThis.AlbumApiService.createAlbumApiService({
    getAuthHeaders: () => ({ Authorization: 'test' }),
    handleUnauthorized: async () => {},
    fetchWithTimeout: async (value) => {
      url = value;
      return { ok: true, json: async () => ({ 'release-groups': releases }) };
    },
  });
  const query = { artist: 'Simon & Garfunkel', album: 'Bookends' };
  assert.equal(
    (await api.searchMusicBrainz('https://sushe.test', query)).id,
    'correct'
  );
  const endpoint = new URL(url).searchParams.get('endpoint');
  assert.equal(
    new URL(endpoint, 'https://musicbrainz.org/').searchParams.get('query'),
    'Simon & Garfunkel Bookends'
  );
  releases = [
    { id: 'wrong', title: 'Other', 'artist-credit': [{ name: query.artist }] },
  ];
  await assert.rejects(
    api.searchMusicBrainz('https://sushe.test', query),
    /match/i
  );
  releases = ['one', 'two'].map((id) => ({
    id,
    title: query.album,
    'artist-credit': [{ name: query.artist }],
  }));
  await assert.rejects(
    api.searchMusicBrainz('https://sushe.test', query),
    /ambiguous/i
  );
});

test('partial RYM sections are not an authoritative empty taxonomy snapshot', () => {
  const document = {
    querySelector: (selector) =>
      selector === '.release_pri_genres' ? {} : null,
    querySelectorAll: () => [],
  };
  const observation = globalThis.RymAlbumExtractor.extract(
    document,
    'https://rateyourmusic.com/release/album/artist/record/'
  );
  assert.equal(observation.taxonomy.complete, false);
});

test('transport honors caller cancellation and times out while consuming the body', async (t) => {
  const controller = new AbortController();
  controller.abort();
  t.mock.method(globalThis, 'fetch', async (_url, { signal }) => {
    signal.throwIfAborted();
    return new globalThis.Response(
      new globalThis.ReadableStream({ start() {} })
    );
  });
  await assert.rejects(
    globalThis.SharedUtils.fetchApiWithTimeout('https://sushe.test', {
      signal: controller.signal,
    }),
    { name: 'AbortError' }
  );
  await assert.rejects(
    globalThis.SharedUtils.fetchApiWithTimeout('https://sushe.test', {}, 10),
    /timed out/
  );
});

test('streamed response size is bounded by bytes and the reader is cancelled', async (t) => {
  let cancelled = false;
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new globalThis.Response(
        new globalThis.ReadableStream({
          pull(controller) {
            controller.enqueue(new Uint8Array(20));
          },
          cancel() {
            cancelled = true;
          },
        })
      )
  );
  await assert.rejects(
    globalThis.SharedUtils.fetchWithTimeout('https://rateyourmusic.com', {
      maxResponseBytes: 10,
    }),
    /size limit/
  );
  assert.equal(cancelled, true);
});

function mockNotifications(t, failures) {
  const calls = [];
  const chrome = {
    runtime: {},
    notifications: {
      create(options, callback) {
        calls.push(options);
        chrome.runtime.lastError =
          calls.length <= failures
            ? { message: 'Image unavailable' }
            : undefined;
        callback();
        delete chrome.runtime.lastError;
      },
    },
  };
  const previous = globalThis.chrome;
  globalThis.chrome = chrome;
  t.after(() => {
    if (previous) globalThis.chrome = previous;
    else delete globalThis.chrome;
  });
  return calls;
}

test('notification artwork failures fall back to the packaged icon without unhandled errors', async (t) => {
  const calls = mockNotifications(t, 1);
  assert.equal(
    await globalThis.SharedUtils.showNotificationWithImage(
      'Added',
      'Album',
      'https://bad-image.test'
    ),
    true
  );
  const options = {
    type: 'basic',
    title: 'Added',
    message: 'Album',
    requireInteraction: false,
    silent: true,
  };
  assert.deepEqual(calls, [
    { ...options, iconUrl: 'https://bad-image.test' },
    { ...options, iconUrl: 'icons/icon128.png' },
  ]);
});

test('a basic notification uses the packaged icon and reports failure without retrying it', async (t) => {
  const calls = mockNotifications(t, 1);
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(
    await globalThis.SharedUtils.showNotification('Error', 'Offline'),
    false
  );
  assert.deepEqual(calls, [
    {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: 'Error',
      message: 'Offline',
      requireInteraction: false,
      silent: true,
    },
  ]);
  assert.equal(warn.mock.callCount(), 1);
});
