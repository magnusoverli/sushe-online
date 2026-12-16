const { describe, it, mock } = require('node:test');
const assert = require('node:assert');
const express = require('express');
const request = require('supertest');

const registerProxyRoutes = require('../routes/api/proxies');
const { createItunesFetch } = require('../utils/itunes-fetch');
const { createMockLogger } = require('./helpers');

const passThrough = (_req, _res, next) => next();

function jsonResponse({
  status = 200,
  contentType = 'application/json',
  body,
}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (h) => (h.toLowerCase() === 'content-type' ? contentType : null),
    },
    json: async () => {
      if (body instanceof Error) throw body;
      return body;
    },
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

function createApp({ mbFetch, fetch: fetchDep, itunesBudget }) {
  const app = express();
  app.use(express.json());
  const logger = createMockLogger();

  registerProxyRoutes(app, {
    ensureAuthAPI: (req, _res, next) => {
      req.user = { _id: 'user-1' };
      next();
    },
    logger,
    fetch: fetchDep || mock.fn(),
    sharp: mock.fn(),
    mbFetch: mbFetch || mock.fn(),
    imageProxyQueue: { add: (fn) => fn() },
    itunesFetch: createItunesFetch({ fetch: fetchDep, budget: itunesBudget }),
    cacheConfigs: {
      public: passThrough,
      images: passThrough,
      static: passThrough,
    },
  });

  return { app, logger };
}

describe('proxy routes: upstream failures', () => {
  it('passes a MusicBrainz 503 through to the client', async () => {
    const { app } = createApp({
      mbFetch: async () => jsonResponse({ status: 503, body: {} }),
    });

    const res = await request(app).get(
      '/api/proxy/musicbrainz?endpoint=artist/1'
    );

    assert.strictEqual(res.status, 503);
    assert.strictEqual(res.body.upstreamStatus, 503);
    assert.strictEqual(res.body.code, 'PROVIDER_BUSY');
  });

  it('passes a MusicBrainz 429 through so callers can distinguish throttling', async () => {
    const { app } = createApp({
      mbFetch: async () => jsonResponse({ status: 429, body: {} }),
    });

    const res = await request(app).get(
      '/api/proxy/musicbrainz?endpoint=artist/1'
    );

    assert.strictEqual(res.status, 429);
  });

  it('answers 500 when the upstream returns 200 with an unusable body', async () => {
    // A 200 carrying HTML says nothing a client could act on, so it stays a
    // server-side failure rather than being reported as an upstream status.
    const { app, logger } = createApp({
      mbFetch: async () =>
        jsonResponse({ status: 200, contentType: 'text/html', body: '<html>' }),
    });

    const res = await request(app).get(
      '/api/proxy/musicbrainz?endpoint=artist/1'
    );

    assert.strictEqual(res.status, 500);
    // The diagnostics collected at the throw site must still reach the log.
    const warned = logger.warn.mock.calls.map((c) => c.arguments[1] || {});
    assert.ok(
      warned.some((meta) => meta.contentType === 'text/html'),
      'expected the offending content-type to be logged'
    );
  });

  it('still returns data on a healthy upstream response', async () => {
    const { app } = createApp({
      mbFetch: async () => jsonResponse({ status: 200, body: { artists: [] } }),
    });

    const res = await request(app).get(
      '/api/proxy/musicbrainz?endpoint=artist/1'
    );

    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.body, { artists: [] });
  });
});

describe('proxy routes: clear failure codes', () => {
  it('answers 502 with PROVIDER_UNREACHABLE when MusicBrainz cannot be reached', async () => {
    const { app } = createApp({
      mbFetch: async () => {
        throw Object.assign(new TypeError('fetch failed'), {
          cause: { code: 'ECONNRESET' },
        });
      },
    });
    const res = await request(app).get(
      '/api/proxy/musicbrainz?endpoint=artist/1'
    );
    assert.strictEqual(res.status, 502);
    assert.strictEqual(res.body.code, 'PROVIDER_UNREACHABLE');
  });

  it('answers 504 with PROVIDER_TIMEOUT when the MusicBrainz queue gives up', async () => {
    const { app } = createApp({
      mbFetch: async () => {
        throw Object.assign(new Error('Request timeout after 10000ms'), {
          name: 'TimeoutError',
          code: 'ETIMEDOUT',
        });
      },
    });
    const res = await request(app).get(
      '/api/proxy/musicbrainz?endpoint=artist/2'
    );
    assert.strictEqual(res.status, 504);
    assert.strictEqual(res.body.code, 'PROVIDER_TIMEOUT');
  });

  it('marks a bad MusicBrainz query as PROVIDER_BAD_REQUEST', async () => {
    const { app } = createApp({
      mbFetch: async () => jsonResponse({ status: 400, body: {} }),
    });
    const res = await request(app).get(
      '/api/proxy/musicbrainz?endpoint=artist/3'
    );
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.code, 'PROVIDER_BAD_REQUEST');
  });
});

describe('proxy routes: iTunes budget', () => {
  it('takes a budget slot before each uncached iTunes call', async () => {
    const acquired = [];
    const fetchDep = mock.fn(async () =>
      jsonResponse({ status: 200, body: { results: [] } })
    );
    const { app } = createApp({
      fetch: fetchDep,
      itunesBudget: {
        acquire: async (options) => {
          acquired.push(options);
        },
      },
    });
    const res = await request(app).get('/api/proxy/itunes?term=Opeth');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(acquired.length, 1);
    assert.ok(acquired[0].maxWaitMs > 0 && acquired[0].maxWaitMs < 3000);
    assert.ok(acquired[0].signal instanceof AbortSignal);
    assert.strictEqual(fetchDep.mock.callCount(), 1);
  });

  it('answers 503 PROVIDER_BUSY without calling Apple when the budget is spent', async () => {
    const { createRateBudget } = require('../utils/rate-budget');
    const fetchDep = mock.fn(async () =>
      jsonResponse({ status: 200, body: { results: [] } })
    );
    const budget = createRateBudget({
      name: 'iTunes',
      limit: 1,
      windowMs: 60000,
    });
    await budget.acquire();
    const { app, logger } = createApp({
      fetch: fetchDep,
      itunesBudget: budget,
    });
    const res = await request(app).get('/api/proxy/itunes?term=Opeth');
    assert.strictEqual(res.status, 503);
    assert.strictEqual(res.body.code, 'PROVIDER_BUSY');
    assert.strictEqual(fetchDep.mock.callCount(), 0);
    assert.strictEqual(logger.warn.mock.callCount(), 0);
  });
});
