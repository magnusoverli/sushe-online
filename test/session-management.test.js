const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const express = require('express');
const { Passport } = require('passport');
const request = require('supertest');
const { configurePassport } = require('../config/passport');
const {
  createSessionMiddleware,
  flashMiddleware,
} = require('../config/session');
const {
  createEnsureAuthAPI,
  recordActivity,
  sanitizeUser,
} = require('../middleware/auth');
const { saveSessionAsync } = require('../utils/session-helpers');
const { createMockLogger } = require('./helpers');

const credentials = {
  email: 'listener@example.test',
  password: 'test-password',
};
const hash = bcrypt.hashSync(credentials.password, 4);
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

// Only emulate the pool boundary. Serialize each write so a fresh store cannot
// read back mutable references from the original request or its session cache.
function createSessionPool() {
  const rows = new Map();
  const operations = [];
  return {
    rows,
    operations,
    async query(sql, params) {
      const operation = sql.split(' ')[0];
      operations.push(operation);
      assert.match(sql, /"session"/);
      if (operation === 'INSERT') {
        const [session, expire, sid] = params;
        rows.set(sid, { sess: JSON.parse(JSON.stringify(session)), expire });
        return { rows: [{ sid }] };
      }
      const [sid, now] = params;
      if (operation === 'SELECT') {
        const row = rows.get(sid);
        return {
          rows:
            row && row.expire >= now
              ? [{ sess: globalThis.structuredClone(row.sess) }]
              : [],
        };
      }
      if (operation === 'DELETE') {
        rows.delete(sid);
        return { rows: [] };
      }
      assert.fail(`Unexpected session operation: ${operation}`);
    },
  };
}

function createApp(t, pool = createSessionPool()) {
  const app = express();
  const user = {
    _id: 'listener',
    username: 'Listener',
    email: credentials.email,
    hash,
    authVersion: '3',
    approvalStatus: 'approved',
  };
  const authService = {
    getUserByEmail: async (email) =>
      email === user.email ? { ...user } : null,
    getUserById: async (id) => (id === user._id ? { ...user } : null),
  };
  const passport = new Passport();
  configurePassport(passport, { authService, bcrypt });
  const ensureAuthAPI = createEnsureAuthAPI({
    authService,
    db: { updateLastActivity: async () => {} },
    recordActivity,
    logger: createMockLogger(),
  });

  let store;
  t.after(async () => {
    store?._sessionCacheCleanup();
    await store?.close();
  });
  app.use(express.json());
  app.use(createSessionMiddleware(pool));
  app.use((req, _res, next) => {
    store = req.sessionStore;
    next();
  });
  app.use(flashMiddleware());
  app.use(passport.initialize());
  app.use(passport.session());
  registerProbes(app, passport, ensureAuthAPI);
  return { app, pool, user, agent: request.agent(app) };
}

function registerProbes(app, passport, ensureAuthAPI) {
  app.get('/session', (req, res) => {
    res.json({
      id: req.sessionID,
      value: req.session.value,
      notice: res.locals.flash.notice,
    });
  });
  app.post('/session', async (req, res) => {
    req.session.value = req.body.value;
    if (req.body.notice) req.flash('notice', req.body.notice);
    if (req.body.short) req.session.cookie.maxAge = MINUTE_MS;
    if (req.body.save) await saveSessionAsync(req);
    res.json({ id: req.sessionID });
  });
  app.post('/login', passport.authenticate('local'), (req, res) => {
    res.json({ id: req.sessionID });
  });
  app.get('/profile', ensureAuthAPI, (req, res) => {
    res.json(sanitizeUser(req.user));
  });
  app.post('/logout', (req, res, next) => {
    req.logout((err) => (err ? next(err) : res.sendStatus(204)));
  });
}

function cookie(response) {
  return response.headers['set-cookie'][0].split(';')[0];
}

function sessionRead(app, response) {
  return request(app).get('/session').set('Cookie', cookie(response));
}

function assertLifetime(row, start, maxAge) {
  assert.ok(row.expire * 1000 >= start + maxAge);
  assert.ok(row.expire * 1000 <= Date.now() + maxAge + 1000);
  assert.equal(
    row.expire,
    Math.ceil(Date.parse(row.sess.cookie.expires) / 1000)
  );
}

test('anonymous reads create no cookies or database rows', async (t) => {
  const { agent, pool } = createApp(t);
  const response = await agent.get('/session').expect(200);
  assert.match(response.body.id, /^[a-f0-9]{32}$/);
  assert.equal(response.headers['set-cookie'], undefined);
  assert.deepEqual(pool.operations, []);
});

test('session cookies are HTTP-only, SameSite Lax and valid for one day', async (t) => {
  const { agent, pool } = createApp(t);
  const start = Date.now();
  const response = await agent
    .post('/session')
    .send({ value: 'saved' })
    .expect(200);
  const header = response.headers['set-cookie'][0];
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=Lax/);
  assert.doesNotMatch(header, /; Secure/);
  assertLifetime(pool.rows.get(response.body.id), start, DAY_MS);
});

for (const save of [false, true]) {
  test(`${save ? 'explicit' : 'automatic'} saves survive a fresh store and subsequent reads use the cache`, async (t) => {
    const { agent, pool } = createApp(t);
    const value = { list: 'favorites', year: 2026 };
    const response = await agent
      .post('/session')
      .send({ value, save })
      .expect(200);
    const expected = { id: response.body.id, value };
    await agent.get('/session').expect(200, expected);
    assert.deepEqual(pool.operations, ['INSERT']);

    const { app } = createApp(t, pool);
    await sessionRead(app, response).expect(200, expected);
    await sessionRead(app, response).expect(200, expected);
    assert.deepEqual(pool.operations, ['INSERT', 'SELECT']);
  });
}

for (const state of ['expired', 'malformed']) {
  test(`a short-lived session is not restored from a row that is ${state}`, async (t) => {
    const { agent, pool } = createApp(t);
    const start = Date.now();
    const response = await agent
      .post('/session')
      .send({ value: 'short', short: true })
      .expect(200);
    const row = pool.rows.get(response.body.id);
    assertLifetime(row, start, MINUTE_MS);
    if (state === 'expired') row.expire = 0;
    else row.sess = '{';

    const { app } = createApp(t, pool);
    const { body } = await sessionRead(app, response).expect(200);
    assert.notEqual(body.id, response.body.id);
    assert.equal(body.value, undefined);
    if (state === 'malformed')
      assert.equal(pool.rows.has(response.body.id), false);
  });
}

test('concurrent clients keep independent session data and one-time flash messages', async (t) => {
  const { agent, app } = createApp(t);
  const other = request.agent(app);
  const [a, b] = await Promise.all([
    agent
      .post('/session')
      .send({ value: 'first', notice: 'welcome' })
      .expect(200),
    other.post('/session').send({ value: 'second' }).expect(200),
  ]);
  assert.notEqual(a.body.id, b.body.id);
  await agent
    .get('/session')
    .expect(200, { ...a.body, value: 'first', notice: ['welcome'] });
  await other.get('/session').expect(200, { ...b.body, value: 'second' });
  await agent.get('/session').expect(200, { ...a.body, value: 'first' });
});

test('Passport rejects incorrect credentials and leaves protected data private', async (t) => {
  const { agent, pool } = createApp(t);
  await agent.get('/profile').expect(401);
  await agent
    .post('/login')
    .send({ ...credentials, password: 'wrong' })
    .expect(401);
  await agent.get('/profile').expect(401);
  assert.equal(pool.rows.size, 0);
});

test('login rotates the session, persists only the identity and isolates clients', async (t) => {
  const { agent, app, pool, user } = createApp(t);
  const initial = await agent
    .post('/session')
    .send({ value: 'anonymous' })
    .expect(200);
  const login = await agent.post('/login').send(credentials).expect(200);
  assert.notEqual(login.body.id, initial.body.id);
  assert.equal(pool.rows.has(initial.body.id), false);
  const stored = pool.rows.get(login.body.id).sess;
  assert.deepEqual(stored.passport.user, {
    id: user._id,
    version: user.authVersion,
  });
  assert.equal(stored.value, undefined);
  await agent.get('/session').expect(200, { id: login.body.id });
  await request(app).get('/profile').expect(401);
  await request(app).get('/profile').set('Cookie', cookie(initial)).expect(401);
  const { body } = await agent.get('/profile').expect(200);
  assert.equal(body.username, user.username);
  assert.equal(body.email, user.email);
  assert.equal(body.hash, undefined);
  user.authVersion = '4';
  await agent.get('/profile').expect(401);
});

test('logout removes the authenticated row and invalidates the previous cookie', async (t) => {
  const { agent, app, pool } = createApp(t);
  const login = await agent.post('/login').send(credentials).expect(200);
  await agent.get('/profile').expect(200);
  await agent.post('/logout').expect(204);
  assert.equal(pool.rows.has(login.body.id), false);
  await agent.get('/profile').expect(401);
  await request(app).get('/profile').set('Cookie', cookie(login)).expect(401);
});
