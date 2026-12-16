const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const registerArtistImageRoutes = require('../routes/api/artist-images');
const { createMockLogger } = require('./helpers');

function appWith(resolve, { authenticated = true } = {}) {
  const app = express();
  registerArtistImageRoutes(app, {
    ensureAuthAPI: (_req, res, next) =>
      authenticated ? next() : res.status(401).json({ error: 'Unauthorized' }),
    logger: createMockLogger(),
    artistImageService: { resolve },
  });
  return app;
}

describe('GET /api/artist-image', () => {
  it('passes the artist to the service and returns its picture', async () => {
    let seen;
    const app = appWith(async (args) => {
      seen = args;
      return { url: 'https://img/a.jpg', source: 'deezer' };
    });
    const res = await request(app)
      .get('/api/artist-image')
      .query({ mbid: 'id-1', name: 'Björk' });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { url: 'https://img/a.jpg', source: 'deezer' });
    assert.match(res.headers['cache-control'], /private/);
    assert.equal(seen.mbid, 'id-1');
    assert.equal(seen.name, 'Björk');
    assert.ok(seen.signal instanceof AbortSignal);
  });

  it('answers 400 for invalid input and 500 for other failures', async () => {
    const invalid = appWith(async () => {
      throw Object.assign(new Error('A MusicBrainz artist ID is required'), {
        status: 400,
      });
    });
    const bad = await request(invalid).get('/api/artist-image');
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /artist ID/);

    const broken = appWith(async () => {
      throw new Error('boom');
    });
    assert.equal((await request(broken).get('/api/artist-image')).status, 500);
  });

  it('prevents HTTP and loader miss caching on temporary failures', async () => {
    const app = appWith(async () => ({ temporary: true }));
    const res = await request(app).get('/api/artist-image').expect(503);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal('url' in res.body, false);
  });

  it('requires a signed-in user', async () => {
    const app = appWith(
      async () => {
        throw new Error('should not run');
      },
      { authenticated: false }
    );
    assert.equal((await request(app).get('/api/artist-image')).status, 401);
  });
});
