const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const session = require('express-session');
const request = require('supertest');
const {
  createSessionAuth,
  createEnsureAuthAPI,
  createRateLimitAdminRequest,
  ensureAuth,
  ensureAdmin,
  sanitizeUser,
} = require('../middleware/auth');
const { createCsrfProtection } = require('../middleware/csrf');
const { createErrorHandler } = require('../middleware/error-handler');
const { createMockLogger, createMockPool } = require('./helpers');
const registerAuth = require('../routes/auth');
const registerImports = require('../routes/admin/historical-list-import');

const csrfPath = '/api/auth/csrf';
const passwordPath = '/settings/change-password';
const adminPath = '/settings/request-admin';
const previewPath = '/api/admin/historical-list-import/preview';
const commitPath = '/api/admin/historical-list-import/commit';

function setup(t, { standalone = false, separateGuard = false } = {}) {
  const app = express();
  app.use(express.json());
  app.use(
    session({ secret: 'test-secret', resave: false, saveUninitialized: false })
  );
  app.use((req, _res, next) => {
    const role = req.get('X-Test-Role') || 'admin';
    if (role !== 'anonymous') req.user = { _id: 'browser', role };
    req.isAuthenticated = () => Boolean(req.user);
    req.flash = () => {};
    next();
  });
  app.post('/test/rotate', (req, res, next) => {
    req.session.regenerate((err) => (err ? next(err) : res.sendStatus(204)));
  });

  const calls = [];
  const trace = (name, middleware) => (req, res, next) => {
    calls.push(name);
    return middleware(req, res, next);
  };
  const logger = createMockLogger();
  const db = createMockPool();
  const adminCodeAttempts = new Map();
  const adminLimit = createRateLimitAdminRequest({ adminCodeAttempts, logger });
  const csrf = trace('csrf', createCsrfProtection());
  const authService = {
    getUserById: async (_id) => ({ _id, role: 'admin' }),
    changePassword: async () => ({
      success: false,
      error: 'Incorrect password',
    }),
    validateAdminCode: () => ({ valid: false, error: 'Incorrect code' }),
  };
  const api = createEnsureAuthAPI({
    authService,
    db,
    logger,
    validateExtensionToken: async (token) =>
      token === 'valid' ? 'extension' : null,
    recordActivity: (req) => calls.push(req.user._id),
    csrfProtection: standalone ? undefined : csrf,
  });
  t.mock.method(
    require('../middleware/rate-limit'),
    'sensitiveSettingsRateLimit',
    trace('password limit', (req, res, next) =>
      req.get('X-Test-Blocked') ? res.sendStatus(429) : next()
    )
  );
  const deps = {
    authService,
    db,
    sanitizeUser,
    adminCodeState: { adminCodeAttempts },
    spotifyTemplate: (_user, token) => token,
    listService: { createList: assert.fail },
    ensureAuth: standalone ? ensureAuth : createSessionAuth(csrf),
    ensureAuthAPI: api,
    ensureAdmin: trace('role', ensureAdmin),
    rateLimitAdminRequest: trace('admin limit', adminLimit),
    csrfProtection: separateGuard
      ? trace('separate', createCsrfProtection())
      : csrf,
  };
  registerAuth(app, deps);
  registerImports(app, deps);
  app.use(createErrorHandler(logger));
  return {
    agent: request.agent(app),
    adminCodeAttempts,
    expectCalls: (...expected) => assert.deepEqual(calls.splice(0), expected),
  };
}

test('browser tokens are issued once per request and expire with the session', async (t) => {
  const { agent, expectCalls } = setup(t);
  const page = await agent.get('/').expect(200);
  const { body } = await agent.get(csrfPath).expect(200);
  assert.ok(body.csrfToken);
  assert.notEqual(body.csrfToken, page.text);
  expectCalls('csrf', 'browser', 'csrf');

  await agent
    .post(passwordPath)
    .send({ _csrf: page.text })
    .expect(400, { error: 'Incorrect password' });
  await agent
    .post(adminPath)
    .set('X-CSRF-Token', body.csrfToken)
    .send({})
    .expect(400, { error: 'Incorrect code' });
  expectCalls('csrf', 'password limit', 'csrf', 'admin limit');

  await agent.post('/test/rotate').expect(204);
  const fresh = await agent.get(csrfPath).expect(200);
  const stale = await agent
    .post(passwordPath)
    .send({ _csrf: body.csrfToken })
    .expect(403);
  assert.equal(stale.body.code, 'CSRF_INVALID');
  await agent
    .post(passwordPath)
    .set('X-Test-Blocked', '1')
    .send({ _csrf: fresh.body.csrfToken })
    .expect(429);
  expectCalls('browser', 'csrf', 'csrf', 'csrf', 'password limit');
});

test('rejected sessions stop before sensitive limiters and admin checks', async (t) => {
  const { agent, expectCalls, adminCodeAttempts } = setup(t);
  await agent
    .get('/')
    .set('X-Test-Role', 'anonymous')
    .expect(302)
    .expect('Location', '/login');
  await agent.get(csrfPath).set('X-Test-Role', 'anonymous').expect(401);
  expectCalls();
  const { text } = await agent.get('/').expect(200);
  await agent
    .post(adminPath)
    .set('X-CSRF-Token', text)
    .send({ _csrf: 'bad' })
    .expect(403);
  assert.equal(adminCodeAttempts.size, 0);
  await agent
    .post(passwordPath)
    .set('X-Test-Blocked', '1')
    .send({})
    .expect(403);
  expectCalls('csrf', 'csrf', 'csrf');
  await agent.post(previewPath).set('X-Test-Role', 'user').send({}).expect(403);
  expectCalls('browser', 'csrf');
  await agent
    .post(previewPath)
    .set('X-Test-Role', 'user')
    .send({ _csrf: text })
    .expect(403, 'Access denied');
  expectCalls('browser', 'csrf', 'role');
});

test('both historical import endpoints validate before admin checks and retain multipart header handling', async (t) => {
  const { agent, expectCalls, adminCodeAttempts } = setup(t);
  const { text } = await agent.get('/').expect(200);
  expectCalls('csrf');
  for (const path of [previewPath, commitPath]) {
    await agent.post(path).field('_csrf', text).expect(403);
    expectCalls('browser', 'csrf');
    await agent
      .post(path)
      .set('X-CSRF-Token', text)
      .field('file', 'fixture')
      .expect(400);
    expectCalls('browser', 'csrf', 'role', 'admin limit');
  }
  adminCodeAttempts.set('browser', { count: 5, firstAttempt: Date.now() });
  await agent
    .post(commitPath)
    .send({ _csrf: text })
    .expect(302)
    .expect('Location', '/');
  expectCalls('browser', 'csrf', 'role', 'admin limit');
});

test('bearer auth keeps the route guard and never borrows a browser token', async (t) => {
  const { agent, expectCalls } = setup(t);
  await agent.get('/').expect(200);
  expectCalls('csrf');
  const bearer = 'Bearer valid';
  await agent
    .get(csrfPath)
    .set('Authorization', bearer)
    .expect(400, { error: 'A browser session is required' });
  expectCalls('extension', 'csrf');
  for (const path of [previewPath, commitPath]) {
    await agent.post(path).set('Authorization', bearer).send({}).expect(400);
    expectCalls('extension', 'role', 'admin limit', 'csrf');
    await agent
      .post(path)
      .set('Authorization', 'Bearer invalid')
      .send({})
      .expect(401);
    expectCalls();
  }
  await agent.post(adminPath).set('Authorization', bearer).send({}).expect(403);
  expectCalls('csrf');
});

test('standalone routers keep their explicit guards in the original order', async (t) => {
  const { agent, expectCalls } = setup(t, { standalone: true });
  await agent.get('/').expect(200);
  await agent.get(csrfPath).expect(200);
  expectCalls('csrf', 'browser', 'csrf');
  await agent.post(passwordPath).send({}).expect(403);
  await agent.post(adminPath).send({}).expect(403);
  expectCalls('password limit', 'csrf', 'csrf');
  await agent.post(commitPath).send({}).expect(403);
  expectCalls('browser', 'role', 'admin limit', 'csrf');
});

test('a different route guard still runs after authenticated session protection', async (t) => {
  const { agent, expectCalls } = setup(t, { separateGuard: true });
  const { text } = await agent.get('/').expect(200);
  await agent.post(passwordPath).send({ _csrf: text }).expect(400);
  expectCalls('csrf', 'separate', 'csrf', 'password limit', 'separate');
  await agent.post(previewPath).send({ _csrf: text }).expect(400);
  expectCalls('browser', 'csrf', 'role', 'admin limit', 'separate');
});
