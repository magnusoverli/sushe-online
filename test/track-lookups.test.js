const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Response } = globalThis;
const { createTrackFetchQueue } = require('../services/track-fetch-queue');
const {
  createTrackResolutionService,
} = require('../services/track-resolution-service');
const { createMockLogger } = require('./helpers');

const artist = 'Artist';
const album = 'Love & Light';
const tracks = [
  { name: 'First', length: 120000 },
  { name: 'Second', length: null },
];

function lookupServices() {
  const calls = [];
  const itunesFetch = async (url) => {
    calls.push(url);
    if (url.includes('/search?'))
      return Response.json({
        results: [
          { collectionId: 1, artistName: 'Other', collectionName: 'Wrong' },
          { collectionId: 2, artistName: artist, collectionName: album },
        ],
      });
    return Response.json({
      results: [
        { wrapperType: 'collection' },
        { wrapperType: 'track', trackName: 'First', trackTimeMillis: 120000 },
        { wrapperType: 'track', trackName: 'Second' },
      ],
    });
  };
  const fetch = async (url) => {
    calls.push(url);
    if (url.includes('/search/album?'))
      return Response.json({
        data: [
          { id: 1, artist: { name: 'Other' }, title: 'Wrong' },
          { id: 2, artist: { name: artist }, title: album },
        ],
      });
    return Response.json({
      tracks: {
        data: [
          { title: 'First', duration: 120 },
          { title: 'Second', duration: 0 },
        ],
      },
    });
  };
  const deps = { itunesFetch, fetch, logger: createMockLogger() };
  return {
    calls,
    queue: createTrackFetchQueue(deps),
    resolver: createTrackResolutionService(deps),
  };
}

for (const [source, method, search, lookup] of [
  [
    'itunes',
    'fetchItunesTracks',
    'https://itunes.apple.com/search?term=Artist%20Love%20%26%20Light&entity=album&limit=5',
    (id) => `https://itunes.apple.com/lookup?id=${id}&entity=song`,
  ],
  [
    'deezer',
    'fetchDeezerTracks',
    'https://api.deezer.com/search/album?q=Artist%20Love%20%26%20Light&limit=5',
    (id) => `https://api.deezer.com/album/${id}`,
  ],
]) {
  test(`${source} keeps scored queue matches and first-hit interactive releases`, async () => {
    const { calls, queue, resolver } = lookupServices();
    assert.deepEqual(await queue[method](artist, album), { tracks, source });
    assert.deepEqual(await resolver[method](artist, album), {
      tracks,
      releaseId: `${source}:1`,
    });
    assert.deepEqual(calls, [search, lookup(2), search, lookup(1)]);
  });
}

test('a busy iTunes budget leaves the Deezer fallback active and keeps queue logging separate', async () => {
  const logger = createMockLogger();
  const deps = {
    logger,
    itunesFetch: async () => {
      throw Object.assign(new Error('busy'), { code: 'PROVIDER_BUSY' });
    },
    fetch: async (url) =>
      url.includes('/search/')
        ? Response.json({ data: [{ id: 7 }] })
        : Response.json({ tracks: { data: [{ title: 'Song' }] } }),
  };
  const resolver = createTrackResolutionService(deps);
  assert.deepEqual(await resolver.runFallbacks(artist, album), {
    tracks: [{ name: 'Song', length: null }],
    releaseId: 'deezer:7',
  });
  assert.equal(logger.error.mock.callCount(), 0);
  const queue = createTrackFetchQueue(deps);
  assert.equal(await queue.fetchItunesTracks(artist, album), null);
  assert.deepEqual(logger.debug.mock.calls[0].arguments, [
    'iTunes track fetch error',
    { error: 'busy' },
  ]);
});
