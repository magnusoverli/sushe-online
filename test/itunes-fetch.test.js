const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Response } = globalThis;
const express = require('express');
const request = require('supertest');
const { createMockLogger } = require('./helpers');
const register = require('../routes/api/proxies');
const { createCoverTransport } = require('../services/cover-transport');
const { createTrackFetchQueue } = require('../services/track-fetch-queue');
const {
  createItunesSource,
} = require('../services/availability/itunes-source');
const {
  createSeedProviders,
} = require('../services/availability/seed-providers');

test('proxy, covers, tracks and availability share the same iTunes search and lookup budget', async () => {
  const calls = [];
  const fetch = async (url, options) => {
    const { hostname, pathname } = new URL(url);
    if (hostname === 'itunes.apple.com') {
      calls.push({
        pathname,
        agent: new Headers(options.headers).get('User-Agent'),
      });
      return Response.json({ results: [{ collectionId: 42 }] });
    }
    assert.equal(hostname, 'api.deezer.com');
    if (pathname === '/search/album')
      return Response.json({ data: [{ id: 7 }] });
    return Response.json({
      tracks: { data: [{ title: 'Song', duration: 5 }] },
    });
  };
  const app = express();
  const pass = (_req, _res, next) => next();
  const deps = { fetch, logger: createMockLogger() };
  register(app, {
    ...deps,
    ensureAuthAPI: pass,
    cacheConfigs: { public: pass, images: pass, static: pass },
    mbFetch: async () => Response.json({ releases: [] }),
  });
  const proxy = (term) => request(app).get('/api/proxy/itunes').query({ term });
  const cover = createCoverTransport(deps);
  const tracks = createTrackFetchQueue(deps);
  const upc = createItunesSource(deps);
  const seeds = createSeedProviders(deps);
  for (let i = 0; i < 15; i++) await proxy(`album ${i}`).expect(200);
  await cover('https://itunes.apple.com/search?term=cover');
  await tracks.fetchItunesTracks('artist', 'album');
  await upc.getLinks({ upc: '1234' });
  await seeds.acquireSeed({ artist: 'artist', album: 'album' });
  assert.equal(calls.length, 20);
  assert.equal(
    calls.filter(({ pathname }) => pathname === '/lookup').length,
    2
  );
  assert.ok(calls.every(({ agent }) => agent?.startsWith('SuSheOnline/')));

  await proxy('album 0').expect(200);
  const busy = await proxy('extra').expect(503);
  assert.equal(busy.body.code, 'PROVIDER_BUSY');
  await assert.rejects(cover('https://itunes.apple.com/search?term=extra'), {
    code: 'PROVIDER_BUSY',
  });
  await tracks.fetchItunesTracks('another', 'album');
  await upc.getLinks({ upc: '5678' });
  await seeds.acquireSeed({ artist: 'another', album: 'album' });
  const fallback = await request(app)
    .get('/api/musicbrainz/tracks')
    .query({
      id: '5f6ab597-f57a-40da-be9e-adad48708203',
      artist: 'Opeth',
      album: 'Still Life',
    })
    .expect(200);
  assert.equal(fallback.body.releaseId, 'deezer:7');
  assert.equal(calls.length, 20);
});
