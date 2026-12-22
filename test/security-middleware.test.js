const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const session = require('express-session');
const compression = require('compression');
const request = require('supertest');
const {
  createCorsMiddleware,
  createHelmetMiddleware,
} = require('../config/security');
const { createCsrfProtection } = require('../middleware/csrf');
const { createErrorHandler } = require('../middleware/error-handler');
const registerSearch = require('../routes/api/search');
const { escapeHtml } = require('../utils/escape-html');
const { validateUnfurlTarget } = require('../utils/unfurl-url');
const { createMockLogger } = require('./helpers');

function createApp(t) {
  const app = express();
  t.mock.method(require('../utils/logger'), 'warn', () => {});
  app.use(createHelmetMiddleware({ cspReportUri: '/csp-report' }));
  app.use(createCorsMiddleware());
  // Compression is mounted directly in index.js, before the static routes.
  app.use(compression({ threshold: 1024 }));
  return app;
}

function createSessionApp(t) {
  const app = createApp(t);
  const logger = createMockLogger();
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());
  app.use(
    session({ secret: 'test-session', resave: false, saveUninitialized: false })
  );
  app.use(createCsrfProtection());
  app.get('/token', (req, res) => res.json({ token: req.csrfToken() }));
  app.all('/message', (req, res) => {
    res.type('html').send(escapeHtml(req.body?.message));
  });
  app.use(createErrorHandler(logger));
  return { app, logger };
}

async function issueToken(agent) {
  const { body } = await agent.get('/token').expect(200);
  assert.ok(body.token);
  return body.token;
}

test('Helmet protects dynamic responses and bypasses static assets', async (t) => {
  const app = createApp(t);
  app.get(['/page', '/js/client.js'], (_req, res) => res.send('ok'));
  const { headers } = await request(app).get('/page').expect(200);
  assert.equal(headers['x-content-type-options'], 'nosniff');
  assert.equal(headers['x-frame-options'], 'SAMEORIGIN');
  assert.equal(headers['x-xss-protection'], '0');
  assert.equal(
    headers['cross-origin-opener-policy'],
    'same-origin-allow-popups'
  );
  assert.equal(headers['content-security-policy'], undefined);
  const report = headers['content-security-policy-report-only'];
  assert.match(report, /object-src 'none'/);
  assert.match(report, /base-uri 'self'/);
  assert.match(report, /report-uri \/csp-report/);

  const asset = await request(app).get('/js/client.js').expect(200, 'ok');
  assert.equal(asset.headers['x-frame-options'], undefined);
  assert.equal(asset.headers['content-security-policy-report-only'], undefined);
});

test('distinct CSRF tokens from one session work in forms and request headers', async (t) => {
  const { app } = createSessionApp(t);
  const browser = request.agent(app);
  const first = await issueToken(browser);
  const second = await issueToken(browser);
  assert.notEqual(first, second);
  await browser
    .post('/message')
    .type('form')
    .send({ _csrf: first, message: 'John & Jane' })
    .expect(200, 'John &amp; Jane');

  const response = await browser
    .patch('/message')
    .set('X-CSRF-Token', second)
    .send({ message: '<script>alert("test")</script>Hello' })
    .expect(200, '&lt;script&gt;alert(&quot;test&quot;)&lt;/script&gt;Hello');
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
});

for (const method of ['post', 'put', 'patch', 'delete']) {
  test(`${method.toUpperCase()} rejects missing, invalid and cross-session CSRF tokens`, async (t) => {
    const { app, logger } = createSessionApp(t);
    const otherToken = await issueToken(request.agent(app));
    const browser = request.agent(app);
    await issueToken(browser);
    for (const body of [{}, { _csrf: 'invalid' }, { _csrf: otherToken }]) {
      const res = await browser[method]('/message')
        .set('User-Agent', 'Test-Agent/1.0')
        .send(body)
        .expect(403);
      assert.equal(res.body.code, 'CSRF_INVALID');
      assert.equal(res.body.error.message, 'Invalid CSRF token');
      assert.equal(res.headers['x-frame-options'], 'SAMEORIGIN');
    }
    const { http } = logger.error.mock.calls[0].arguments[1];
    assert.equal(http.userAgent, 'Test-Agent/1.0');
    assert.equal(http.method, method.toUpperCase());
  });
}

test('empty and null values render safely and large escaped responses support gzip', async (t) => {
  const browser = request.agent(createSessionApp(t).app);
  const token = await issueToken(browser);
  const render = (body) =>
    browser
      .post('/message')
      .set('X-CSRF-Token', token)
      .set('Accept-Encoding', 'gzip')
      .send(body);
  for (const body of [{}, { message: null }]) {
    const res = await render(body).expect(200, '');
    assert.equal(res.headers['content-encoding'], undefined);
  }
  const message = 'Hello <world>'.repeat(100);
  await render({ message })
    .expect('Content-Encoding', 'gzip')
    .expect(200, 'Hello &lt;world&gt;'.repeat(100));
});

test('unfurl validation rejects script URLs before any network request', () => {
  assert.equal(validateUnfurlTarget('javascript:alert("evil")').valid, false);
  assert.equal(validateUnfurlTarget('https://example.test/path').valid, true);
});

test('album search limits requests and keeps internal service errors out of responses', async (t) => {
  // The exported limiter reads its environment when the module is loaded.
  t.mock.property(process, 'env', {
    ...process.env,
    DISABLE_RATE_LIMITING: 'false',
    RATE_LIMIT_SEARCH_MAX: '2',
  });
  const { searchRateLimit } = require('../middleware/rate-limit');
  const app = createApp(t);
  const logger = createMockLogger();
  const searchUserAlbums = t.mock.fn(async ({ query }) => {
    if (query === 'failure') throw new Error('private service detail');
    return { results: [] };
  });
  registerSearch(app, {
    searchRateLimit,
    logger,
    searchService: { searchUserAlbums },
    ensureAuthAPI(req, _res, next) {
      req.user = { _id: 'test-user' };
      next();
    },
  });

  const search = (q) => request(app).get('/api/search/albums').query({ q });
  await search('artist')
    .expect('RateLimit-Remaining', '1')
    .expect(200, { results: [] });
  await search('failure')
    .expect('RateLimit-Remaining', '0')
    .expect(500, { error: 'Error searching albums' });
  assert.equal(
    logger.error.mock.calls[0].arguments[1].error,
    'private service detail'
  );
  const blocked = await search('artist').expect(429);
  assert.ok(Number(blocked.headers['retry-after']) > 0);
  assert.equal(String(blocked.body.retryAfter), blocked.headers['retry-after']);
  assert.equal(searchUserAlbums.mock.callCount(), 2);
});
