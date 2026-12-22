const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const registerSpotify = require('../routes/api/spotify');
const registerTidal = require('../routes/api/tidal');
const { createServiceAuthMiddleware } = require('../middleware/service-auth');
const { createMockLogger } = require('./helpers');

const query = { artist: 'Radiohead', album: 'OK Computer', track: '2' };
const album = {
  id: 'album-1',
  name: query.album,
  artists: [{ name: query.artist }],
};
const albumTracks = [
  { id: 'first', name: 'Airbag' },
  { id: 'second', name: 'Paranoid Android' },
];
const { Response } = globalThis;

function spotifyResponse(url, { albums, tracks, fallback }) {
  if (url.pathname === '/v1/search') {
    switch (url.searchParams.get('type')) {
      case 'album':
        return Response.json({ albums: { items: albums } });
      case 'track':
        return Response.json({ tracks: { items: fallback } });
    }
  }
  if (url.pathname === '/v1/albums/album-1/tracks') {
    return Response.json({ items: tracks });
  }
  throw new Error(`Unexpected Spotify request: ${url}`);
}

function tidalResponse(url, { albums, tracks, fallback }) {
  if (url.pathname === '/v2/searchResults') {
    const type = url.searchParams.get('include');
    const hits = { albums, tracks: fallback }[type];
    const data = hits.map(({ id }) => ({ id }));
    return Response.json({ data: [{ relationships: { [type]: { data } } }] });
  }
  if (url.pathname === '/v2/albums/album-1/relationships/items') {
    return Response.json({ data: tracks.map(({ id }) => ({ id })) });
  }
  const track = tracks.find(({ id }) => url.pathname === `/v2/tracks/${id}`);
  if (track) {
    return Response.json({ data: { attributes: { title: track.name } } });
  }
  throw new Error(`Unexpected Tidal request: ${url}`);
}

const providers = {
  spotify: { register: registerSpotify, respond: spotifyResponse },
  tidal: { register: registerTidal, respond: tidalResponse },
};

function trackApi(service, options = {}) {
  const app = express();
  const logger = createMockLogger();
  const userService = {};
  const validateToken = async () =>
    options.expired
      ? { success: false, error: 'TOKEN_EXPIRED', message: 'Token expired' }
      : { success: true, [`${service}Auth`]: { access_token: 'test-token' } };
  const auth = createServiceAuthMiddleware({
    ensureValidSpotifyToken: validateToken,
    ensureValidTidalToken: validateToken,
    userService,
    logger,
  });
  const calls = [];
  const { register, respond } = providers[service];
  register(app, {
    ...auth,
    logger,
    userService,
    ensureAuthAPI(req, _res, next) {
      req.user = { _id: 'listener', tidalCountry: options.country };
      next();
    },
    async fetch(input, { headers }) {
      const url = new URL(input);
      calls.push({ url, headers });
      if (options.status) {
        return Response.json(
          { error: { message: 'Provider unavailable' } },
          { status: options.status }
        );
      }
      return respond(url, {
        albums: [album],
        tracks: albumTracks,
        fallback: [],
        ...options,
      });
    },
  });
  const search = (params = query) =>
    request(app).get(`/api/${service}/track`).query(params);
  return { search, calls };
}

for (const service of Object.keys(providers)) {
  for (const key of ['artist', 'album', 'track']) {
    test(`${service} rejects a missing ${key} before searching`, async () => {
      const { search, calls } = trackApi(service);
      const params = { ...query };
      delete params[key];
      await search(params).expect(400, {
        error: 'artist, album, and track are required',
      });
      assert.equal(calls.length, 0);
    });
  }

  test(`${service} rejects expired credentials before searching`, async () => {
    const { search, calls } = trackApi(service, { expired: true });
    await search().expect(401, {
      error: 'Token expired',
      code: 'TOKEN_EXPIRED',
      service,
    });
    assert.equal(calls.length, 0);
  });

  for (const [track, id] of [
    ['2', 'second'],
    ['#2', 'second'],
    ['AIRBAG', 'first'],
    ['3. Airbag', 'first'],
    ['3 - Airbag', 'first'],
    ['Android', 'second'],
  ]) {
    test(`${service} finds "${track}" on the album`, async () => {
      const { search, calls } = trackApi(service);
      await search({ ...query, track }).expect(200, { id });
      assert.ok(calls.length > 0);
      for (const { headers } of calls) {
        assert.equal(headers.Authorization, 'Bearer test-token');
      }
    });
  }

  test(`${service} prefers an exact numeric title to a position`, async () => {
    const tracks = [{ id: 'title', name: '2' }, albumTracks[1]];
    const { search } = trackApi(service, { tracks });
    await search().expect(200, { id: 'title' });
    await search({ ...query, track: '#2' }).expect(200, { id: 'second' });
  });

  for (const track of ['0', '-1', '3', 'Missing']) {
    test(`${service} returns 404 for "${track}" without a fallback hit`, async () => {
      const { search } = trackApi(service);
      await search({ ...query, track }).expect(404, {
        error: 'Track not found',
      });
    });
  }

  test(`${service} returns 404 when the album is missing`, async () => {
    const { search } = trackApi(service, { albums: [] });
    const error = service === 'spotify' ? 'Album not found' : 'Track not found';
    await search().expect(404, { error });
  });

  for (const [track, spotifyTitle, tidalTitle] of [
    ['3 - Rock & Roll', 'Rock & Roll', 'Rock & Roll'],
    ['3  Days', '3 Days', '3  Days'],
  ]) {
    test(`${service} searches directly for "${track}" when the album has no match`, async () => {
      const fallback = [{ id: 'direct', name: track }];
      const { search, calls } = trackApi(service, { fallback });
      await search({ ...query, track }).expect(200, { id: 'direct' });
      const { searchParams } = calls.at(-1).url;
      if (service === 'spotify') {
        assert.equal(
          searchParams.get('q'),
          `track:${spotifyTitle} album:OK Computer artist:Radiohead`
        );
      } else {
        assert.equal(
          searchParams.get('filter[query]'),
          `${tidalTitle} Radiohead`
        );
      }
    });
  }
}

test('Spotify encodes special characters in album searches', async () => {
  const name = 'Rock & Roll';
  const { search, calls } = trackApi('spotify', {
    albums: [{ ...album, name }],
  });
  await search({ ...query, album: name }).expect(200, { id: 'second' });
  assert.ok(
    calls.some(
      ({ url }) =>
        url.searchParams.get('q') === 'album:Rock & Roll artist:Radiohead'
    )
  );
});

test('Spotify distinguishes an empty album from an unknown track', async () => {
  const { search } = trackApi('spotify', { tracks: [] });
  await search().expect(404, { error: 'Album has no tracks' });
});

for (const [status, expected, code] of [
  [401, 401, 'TOKEN_EXPIRED'],
  [403, 403, 'SPOTIFY_FORBIDDEN'],
  [429, 429, 'RATE_LIMITED'],
  [503, 502, 'SPOTIFY_API_ERROR'],
]) {
  test(`Spotify translates a provider ${status} to ${code}`, async () => {
    const { search } = trackApi('spotify', { status });
    const { body } = await search().expect(expected);
    assert.equal(body.code, code);
    assert.equal(body.service, 'spotify');
    if (status === 403) assert.equal(body.action, 'reauth');
  });
}

for (const [country, expected] of [
  [undefined, 'US'],
  ['GB', 'GB'],
]) {
  test(`Tidal searches and fetches track details using ${expected}`, async () => {
    const { search, calls } = trackApi('tidal', { country });
    await search({
      ...query,
      album: "It's Rock & Roll",
      track: 'Airbag',
    }).expect(200, { id: 'first' });
    assert.equal(
      calls[0].url.searchParams.get('filter[query]'),
      "It's Rock & Roll Radiohead"
    );
    assert.ok(calls.some(({ url }) => url.pathname === '/v2/tracks/first'));
    for (const { url } of calls) {
      assert.equal(url.searchParams.get('countryCode'), expected);
    }
  });
}

test('Tidal skips detail requests for an explicit position', async () => {
  const { search, calls } = trackApi('tidal');
  await search({ ...query, track: '#2' }).expect(200, { id: 'second' });
  assert.deepEqual(
    calls.map(({ url }) => url.pathname),
    ['/v2/searchResults', '/v2/albums/album-1/relationships/items']
  );
});

test('Tidal hides provider errors behind a 500 response', async () => {
  const { search } = trackApi('tidal', { status: 503 });
  await search().expect(500, { error: 'Error searching Tidal track' });
});
