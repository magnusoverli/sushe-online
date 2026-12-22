const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const { Response, ReadableStream } = globalThis;
const registerSpotify = require('../routes/api/spotify');
const { createServiceAuthMiddleware } = require('../middleware/service-auth');
const { createSpotifyAuth } = require('../utils/spotify-auth');
const { events } = require('../utils/outbound-metrics');
const { withOutboundSignal } = require('../utils/outbound-lifecycle');
const { createMockLogger } = require('./helpers');

const env = { SPOTIFY_CLIENT_ID: 'id', SPOTIFY_CLIENT_SECRET: 'secret' };
const tokenLimit = 64 * 1024;
const token = JSON.stringify({
  access_token: 'fresh',
  expires_in: 3600,
  refresh_token: 'rotated',
});

function listener(expiresAt) {
  return {
    _id: 'listener',
    spotifyAuth: {
      access_token: 'old',
      refresh_token: 'original',
      expires_at: expiresAt,
    },
  };
}

async function countFailures(kind) {
  const { values } = await events.get();
  return values.find((entry) => entry.labels.kind === kind)?.value ?? 0;
}

function devices(fetch, { expired, signal } = {}) {
  const app = express();
  const logger = createMockLogger();
  const auth = createSpotifyAuth({ fetch, logger, env });
  const { requireSpotifyAuth } = createServiceAuthMiddleware({
    ensureValidSpotifyToken: auth.ensureValidSpotifyToken,
    userService: {},
    logger,
  });
  registerSpotify(app, {
    fetch,
    logger,
    requireSpotifyAuth,
    ensureAuthAPI(req, _res, next) {
      req.user = listener(expired ? 1 : Date.now() + 3600000);
      if (signal) return withOutboundSignal(signal, next);
      next();
    },
  });
  return request(app).get('/api/spotify/devices');
}

test('Spotify shares one refresh at the five-minute boundary even after caller abort', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000000 });
  const fetch = t.mock.fn(async () => new Response(token.padEnd(tokenLimit)));
  const saveOAuthToken = t.mock.fn(async () => true);
  const validate = (user) =>
    createSpotifyAuth({
      fetch,
      logger: createMockLogger(),
      env,
    }).ensureValidSpotifyToken(user, { saveOAuthToken });
  const boundary = Date.now() + 5 * 60 * 1000;
  const valid = await validate(listener(boundary + 1));
  assert.equal(valid.spotifyAuth.access_token, 'old');
  assert.equal(fetch.mock.callCount(), 0);

  const users = [listener(boundary), listener(boundary)];
  const results = await withOutboundSignal(AbortSignal.abort(), () =>
    Promise.all(users.map(validate))
  );
  assert.equal(fetch.mock.callCount(), 1);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, 'https://accounts.spotify.com/api/token');
  assert.equal(options.method, 'POST');
  assert.equal(options.redirect, 'manual');
  assert.equal(saveOAuthToken.mock.callCount(), 1);
  assert.deepEqual(saveOAuthToken.mock.calls[0].arguments, [
    'listener',
    'spotifyAuth',
    users[0].spotifyAuth,
    'original',
  ]);
  for (const [index, result] of results.entries()) {
    assert.equal(result.persisted, true);
    assert.equal(users[index].spotifyAuth.access_token, 'fresh');
    assert.equal(users[index].spotifyAuth.refresh_token, 'rotated');
  }
});

test('Spotify rejects a token over 64 KiB without draining the remaining body', async (t) => {
  const cancel = t.mock.fn();
  const fetch = t.mock.fn(
    async () =>
      new Response(
        new ReadableStream(
          {
            start(controller) {
              controller.enqueue(new Uint8Array(tokenLimit + 1));
            },
            pull(controller) {
              controller.close();
            },
            cancel,
          },
          { highWaterMark: 0 }
        )
      )
  );
  const before = await countFailures('transport_oversized');
  await devices(fetch, { expired: true }).expect(401, {
    error: 'Failed to refresh Spotify connection. Please reconnect.',
    code: 'TOKEN_REFRESH_FAILED',
    service: 'spotify',
  });
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(cancel.mock.callCount(), 1);
  assert.equal(await countFailures('transport_oversized'), before + 1);
});

for (const expired of [false, true]) {
  const operation = expired ? 'token refresh' : 'device lookup';
  test(`Spotify counts one failed body read per ${operation}`, async (t) => {
    const fetch = t.mock.fn(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new Error('broken body'));
            },
          })
        )
    );
    const before = await countFailures('transport_failed');
    const { body } = await devices(fetch, { expired }).expect(
      expired ? 401 : 500
    );
    if (expired) assert.equal(body.code, 'TOKEN_REFRESH_FAILED');
    else assert.equal(body.error, 'Error fetching Spotify devices');
    assert.equal(fetch.mock.callCount(), 1);
    assert.equal(await countFailures('transport_failed'), before + 1);
  });
}

test('cancelling a device read aborts the transport and counts one cancellation', async (t) => {
  const controller = new AbortController();
  const fetch = t.mock.fn(async () => {
    controller.abort();
    return Response.json({ devices: [] });
  });
  const before = await countFailures('transport_cancelled');
  await devices(fetch, { signal: controller.signal }).expect(500, {
    error: 'Error fetching Spotify devices',
  });
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fetch.mock.calls[0].arguments[1].signal.aborted, true);
  assert.equal(await countFailures('transport_cancelled'), before + 1);
});

test('Spotify surfaces an upstream devices 401 without replaying the request', async (t) => {
  const fetch = t.mock.fn(async () => new Response('', { status: 401 }));
  await devices(fetch).expect(401, {
    error: 'Spotify authentication expired',
    code: 'TOKEN_EXPIRED',
    service: 'spotify',
  });
  assert.equal(fetch.mock.callCount(), 1);
});
