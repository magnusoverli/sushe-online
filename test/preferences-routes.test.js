const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const registerPreferences = require('../routes/preferences');
const { createMockDb } = require('./helpers');

const USER_ID = 'listener';
const BASE = '/api/preferences';
const NO_PREFS = 'No preferences found. Sync will run automatically.';
const syncedAt = '2026-01-01T00:00:00.000Z';
const updatedAt = '2026-01-02T00:00:00.000Z';
const spotify = {
  topArtists: {
    short_term: [{ name: 'Artist A' }],
    medium_term: [{ name: 'Artist B' }],
    long_term: [{ name: 'Artist C' }],
  },
  topTracks: { medium_term: [{ name: 'Song', artist: 'Artist A' }] },
  savedAlbums: [{ id: 'first' }, { id: 'second' }, { id: 'third' }],
  syncedAt,
};
const genres = [{ name: 'Rock', score: 0.9, sources: ['internal'] }];
const artists = [{ name: 'Artist A', score: 0.8, sources: ['spotify'] }];
const prefs = {
  top_genres: [{ name: 'Rock', count: 7 }],
  top_artists: [{ name: 'Artist B', count: 3 }],
  top_countries: [{ name: 'Norway', count: 5 }],
  total_albums: 10,
  spotify_top_artists: spotify.topArtists,
  spotify_top_tracks: spotify.topTracks,
  spotify_saved_albums: spotify.savedAlbums,
  spotify_synced_at: syncedAt,
  genre_affinity: genres,
  artist_affinity: artists,
  country_affinity: [{ name: 'Norway', score: 0.5 }],
  artist_countries: { 'Artist B': { country: 'NO' } },
  updated_at: updatedAt,
};

function preferencesApi({ row = prefs, connected = false } = {}) {
  const raw = mock.fn(async () => ({ rows: row ? [row] : [] }));
  const app = express();
  app.use(express.json());
  registerPreferences(app, {
    db: createMockDb(raw),
    ensureAuthAPI(req, _res, next) {
      req.user = { _id: USER_ID };
      if (connected) req.user.spotifyAuth = { access_token: 'test-token' };
      next();
    },
  });
  return { api: request(app), raw };
}

function assertStoredRankings(raw, expected) {
  const [user, genres, artists, countries, totalAlbums] =
    raw.mock.calls[1].arguments[1];
  assert.equal(user, USER_ID);
  assert.deepEqual(JSON.parse(genres), expected.topGenres);
  assert.deepEqual(JSON.parse(artists), expected.topArtists);
  assert.deepEqual(JSON.parse(countries), expected.topCountries);
  assert.equal(totalAlbums, expected.totalAlbums);
}

test('GET preferences returns full preferences for the signed-in user', async () => {
  const { api, raw } = preferencesApi();
  await api.get(`${BASE}?userId=other`).expect(200, {
    success: true,
    data: {
      topGenres: prefs.top_genres,
      topArtists: prefs.top_artists,
      topCountries: prefs.top_countries,
      totalAlbums: 10,
      spotify,
      affinity: { genres, artists },
      countryAffinity: prefs.country_affinity,
      artistCountries: prefs.artist_countries,
      updatedAt,
    },
  });
  assert.deepEqual(raw.mock.calls[0].arguments[1], [USER_ID]);
});

for (const [path, data] of [
  ['genres', { internal: prefs.top_genres, affinity: genres, updatedAt }],
  [
    'artists',
    {
      internal: prefs.top_artists,
      spotify: spotify.topArtists,
      affinity: artists,
      updatedAt,
    },
  ],
  ['countries', { countries: prefs.top_countries, totalAlbums: 10, updatedAt }],
  ['spotify', spotify],
  ['affinity', { genres, artists, updatedAt }],
]) {
  test(`GET preferences/${path} returns the requested data`, async () => {
    const { api } = preferencesApi();
    await api.get(`${BASE}/${path}`).expect(200, { success: true, data });
  });
}

for (const [path, expected] of [
  ['', { data: null, message: NO_PREFS }],
  ['/summary', { data: null }],
  ['/genres', { data: { internal: [], affinity: [] } }],
  ['/artists', { data: { internal: [], spotify: {}, affinity: [] } }],
  ['/countries', { data: { countries: [] } }],
  ['/spotify', { data: null, message: 'Spotify not connected' }],
  ['/spotify/tracks', { data: {} }],
  ['/spotify/artists?range=short_term', { data: [] }],
  ['/spotify/albums', { data: [], total: 0 }],
  ['/affinity', { data: { genres: [], artists: [] } }],
  ['/affinity/artists', { data: [] }],
  ['/affinity/genres', { data: [] }],
]) {
  test(`GET preferences${path} handles a missing preference row`, async () => {
    const { api } = preferencesApi({ row: null });
    await api.get(BASE + path).expect(200, { success: true, ...expected });
  });
}

test('GET status distinguishes recent internal activity from stale Spotify data', async () => {
  const recent = new Date().toISOString();
  const { api } = preferencesApi({
    connected: true,
    row: { updated_at: recent, spotify_synced_at: null },
  });
  await api.get(`${BASE}/status`).expect(200, {
    success: true,
    data: {
      exists: true,
      lastUpdated: recent,
      spotifySyncedAt: null,
      needsRefresh: { needsInternalRefresh: false, needsSpotifyRefresh: true },
      hasSpotifyAuth: true,
    },
  });
  await api.get(`${BASE}/spotify`).expect(200, {
    success: true,
    data: null,
    message: 'Spotify data not yet synced',
  });
});

for (const [path, ranges, range] of [
  ['artists', spotify.topArtists, 'short_term'],
  ['tracks', spotify.topTracks, 'medium_term'],
]) {
  test(`Spotify ${path} returns all ranges without a valid filter`, async () => {
    const { api } = preferencesApi();
    for (const query of [{}, { range: 'unknown' }]) {
      await api
        .get(`${BASE}/spotify/${path}`)
        .query(query)
        .expect(200, { success: true, data: ranges, syncedAt });
    }
  });

  test(`Spotify ${path} returns just the requested range`, async () => {
    const { api } = preferencesApi();
    await api
      .get(`${BASE}/spotify/${path}`)
      .query({ range })
      .expect(200, { success: true, data: ranges[range], range });
  });
}

test('saved albums paginate without changing the total', async () => {
  const { api } = preferencesApi();
  await api.get(`${BASE}/spotify/albums?offset=1&limit=1`).expect(200, {
    success: true,
    data: [{ id: 'second' }],
    offset: 1,
    limit: 1,
    total: 3,
    syncedAt,
  });
});

for (const [path, field, limit, size] of [
  ['genres', 'genre_affinity', 2, 2],
  ['artists', 'artist_affinity', 150, 100],
]) {
  test(`GET affinity/${path} applies the limit and reports the full total`, async () => {
    const items = Array.from({ length: 101 }, (_, i) => ({
      name: `item-${i}`,
      sources: ['internal', 'spotify'],
    }));
    const { api } = preferencesApi({ row: { ...prefs, [field]: items } });
    await api.get(`${BASE}/affinity/${path}?limit=${limit}`).expect(200, {
      success: true,
      data: items.slice(0, size),
      total: 101,
      updatedAt,
    });
  });
}

test('GET summary returns only the first five entries of each ranking', async () => {
  const ranking = (label) =>
    Array.from({ length: 6 }, (_, i) => ({ name: `${label} ${i}` }));
  const row = {
    ...prefs,
    genre_affinity: ranking('Genre'),
    artist_affinity: ranking('Artist'),
    top_countries: ranking('Country'),
  };
  const { api } = preferencesApi({ row });
  await api.get(`${BASE}/summary`).expect(200, {
    success: true,
    data: {
      topGenres: row.genre_affinity.slice(0, 5),
      topArtists: row.artist_affinity.slice(0, 5),
      topCountries: row.top_countries.slice(0, 5),
      totalAlbums: 10,
      hasSpotify: true,
      lastUpdated: updatedAt,
    },
  });
});

for (const [payload, mainOnly] of [
  [{}, false],
  [{ mainOnly: true }, true],
]) {
  test(`POST aggregate binds mainOnly=${mainOnly} and saves the returned rankings`, async () => {
    const row = { artist: 'A', country: 'NO', genre_1: 'Rock', position: 1 };
    const { api, raw } = preferencesApi({ row });
    const { body } = await api
      .post(`${BASE}/aggregate`)
      .send(payload)
      .expect(200);
    assert.deepEqual(body, {
      success: true,
      message: 'Internal preferences re-aggregated',
      data: {
        topGenres: [{ name: 'Rock', count: 1, points: 60 }],
        topArtists: [{ name: 'A', count: 1, points: 60 }],
        topCountries: [{ name: 'NO', count: 1, points: 60 }],
        totalAlbums: 1,
      },
    });
    assert.deepEqual(raw.mock.calls[0].arguments[1], [USER_ID, mainOnly]);
    assertStoredRankings(raw, body.data);
  });
}

async function sync(t, connected) {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    globalThis.Response.json(
      { error: { message: 'Token expired' } },
      { status: 401 }
    )
  );
  const { api, raw } = preferencesApi({ connected, row: null });
  const { body } = await api.post(`${BASE}/sync`).expect(200);
  assertStoredRankings(raw, {
    topGenres: [],
    topArtists: [],
    topCountries: [],
    totalAlbums: 0,
  });
  assert.equal(fetch.mock.callCount(), connected ? 1 : 0);
  return body;
}

test('POST sync saves empty internal rankings without provider access', async (t) => {
  const body = await sync(t, false);
  assert.equal(body.success, true);
  assert.equal(body.message, 'Preferences synced successfully');
  assert.deepEqual(body.data.errors, []);
  assert.ok(body.data.duration >= 0);
});

test('POST sync reports a Spotify failure and still saves internal preferences', async (t) => {
  const body = await sync(t, true);
  assert.equal(body.success, false);
  assert.equal(body.message, 'Sync completed with some errors');
  assert.deepEqual(body.data.errors, [
    { source: 'spotify', error: 'Spotify API error: 401 - Token expired' },
  ]);
});

test('GET preferences hides database errors behind a 500 response', async () => {
  const { api, raw } = preferencesApi();
  raw.mock.mockImplementationOnce(async () => {
    throw new Error('Private database detail');
  });
  await api.get(BASE).expect(500, { error: 'Error fetching preferences' });
});
