const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const session = require('express-session');
const { Passport } = require('passport');
const { configurePassport } = require('../config/passport');
const { flashMiddleware } = require('../config/session');
const { createAuthService } = require('../services/auth-service');
const { createUserService } = require('../services/user-service');
const {
  createSessionAuth,
  createEnsureAuthAPI,
  sanitizeUser,
} = require('../middleware/auth');
const { createCsrfProtection } = require('../middleware/csrf');
const { createErrorHandler } = require('../middleware/error-handler');
const limits = require('../middleware/rate-limit');
const registerAuthRoutes = require('../routes/auth');
const templates = require('../templates');
const validators = require('../utils/validators');
const { createMockLogger } = require('./helpers');

const APPROVAL_STATUS_INDEX = 10;
const login = { email: 'member@example.com', password: 'password123' };
const registration = {
  email: 'new@example.com',
  username: 'newuser',
  password: login.password,
  confirmPassword: login.password,
};

// Return database rows so the real repository and Passport map each identity.
function createStorage(t) {
  const member = {
    _id: 'member-id',
    email: login.email,
    username: 'member',
    hash: 'fixture-hash',
    approval_status: 'approved',
    auth_version: 1,
  };
  const users = [member];
  const activity = [];
  const raw = t.mock.fn(async (_sql, values, { name }) => {
    const [first, second] = values;
    switch (name) {
      case 'auth-service-registration-duplicates':
        return {
          rows: users.filter((u) => u.email === first || u.username === second),
        };
      case 'auth-service-register-user': {
        const [_id, email, username, hash] = values;
        const user = {
          _id,
          email,
          username,
          hash,
          approval_status: values[APPROVAL_STATUS_INDEX],
        };
        users.push(user);
        return { rows: [user] };
      }
      case 'users-repo-find-by-email':
        return { rows: users.filter((u) => u.email === first) };
      case 'users-repo-find-by-id':
        return { rows: users.filter((u) => u._id === first) };
      case 'users-repo-update-last-activity':
        activity.push(second);
        return { rowCount: 1 };
      default:
        assert.fail(`Unexpected database operation: ${name}`);
    }
  });
  return { db: { raw }, member, users, activity };
}

let nextAddress = 1;

// The production limiters share a store across apps. Give each fixture
// a distinct client address and clear only its counters after the test.
function createAgent(t, app) {
  const ip = `192.0.2.${nextAddress++}`;
  app.set('trust proxy', 'loopback');
  t.after(async () => {
    await limits.loginRateLimit.resetKey?.(ip);
    await limits.registerRateLimit.resetKey?.(ip);
  });
  return request.agent(app).set('X-Forwarded-For', ip);
}

function setup(t) {
  const app = express();
  const storage = createStorage(t);
  const { db } = storage;
  const logger = createMockLogger();
  const bcrypt = {
    hash: t.mock.fn(async () => 'fixture-hash'),
    compare: t.mock.fn(
      async (password, hash) =>
        password === login.password && hash === 'fixture-hash'
    ),
  };
  const authService = createAuthService({ db, bcrypt, logger });
  const passport = new Passport();
  configurePassport(passport, { authService, bcrypt });
  const createEvent = t.mock.fn(async () => {});
  app.locals.adminEventService = { createEvent };

  app.use(express.urlencoded({ extended: false }), express.json());
  app.use(
    session({
      secret: 'auth-route-fixture',
      resave: false,
      saveUninitialized: false,
    })
  );
  app.use(flashMiddleware(), passport.initialize(), passport.session());

  const csrfProtection = createCsrfProtection();
  registerAuthRoutes(app, {
    ...templates,
    authService,
    db,
    passport,
    csrfProtection,
    sanitizeUser,
    ...validators,
    userService: createUserService({ db, logger }),
    ensureAuth: createSessionAuth(csrfProtection),
    ensureAuthAPI: createEnsureAuthAPI({
      authService,
      db,
      logger,
      csrfProtection,
      recordActivity: t.mock.fn(),
      validateExtensionToken: assert.fail,
    }),
    rateLimitAdminRequest: assert.fail,
  });
  app.use(createErrorHandler(logger));
  return { app, agent: createAgent(t, app), bcrypt, createEvent, ...storage };
}

async function getForm(agent, path) {
  const { text } = await agent.get(path).expect(200);
  const token = text.match(/name="_csrf" value="([^"]+)"/)?.[1];
  assert.ok(token);
  return { text, token };
}

async function submit(agent, path, fields, destination) {
  const { token } = await getForm(agent, path);
  return agent
    .post(path)
    .type('form')
    .send({ ...fields, _csrf: token })
    .expect(302)
    .expect('Location', destination);
}

async function loginError(agent, credentials) {
  await submit(agent, '/login', credentials, '/login');
  const { text } = await getForm(agent, '/login');
  const message = text.match(/data-flash-content="([^"]+)"/)?.[1];
  assert.ok(message);
  await agent.get('/').expect(302).expect('Location', '/login');
  return message;
}

for (const [path, fields] of [
  ['/register', registration],
  ['/login', login],
]) {
  test(`${path} renders the form with a CSRF token`, async (t) => {
    const { agent } = setup(t);
    const { text } = await getForm(agent, path);
    assert.ok(text.includes(`<form method="post" action="${path}"`));
    for (const name of Object.keys(fields))
      assert.ok(text.includes(`name="${name}"`));
  });

  for (const token of [undefined, 'invalid']) {
    test(`${path} rejects ${token ? 'an invalid' : 'a missing'} CSRF token before user lookup`, async (t) => {
      const { agent, db } = setup(t);
      await getForm(agent, path);
      const { body } = await agent
        .post(path)
        .send({ ...fields, _csrf: token })
        .expect(403);
      assert.equal(body.code, 'CSRF_INVALID');
      assert.equal(body.error.message, 'Invalid CSRF token');
      assert.equal(db.raw.mock.callCount(), 0);
    });
  }
}

test('registration creates one pending account and requests approval before login', async (t) => {
  const { agent, users, bcrypt, createEvent } = setup(t);
  await submit(agent, '/register', registration, '/login');
  assert.equal(users.length, 2);
  const pending = users[1];
  assert.equal(bcrypt.hash.mock.callCount(), 1);
  assert.equal(bcrypt.hash.mock.calls[0].arguments[0], registration.password);
  assert.equal(pending.hash, 'fixture-hash');
  assert.equal(pending.approval_status, 'pending');
  assert.equal(createEvent.mock.callCount(), 1);
  const [event] = createEvent.mock.calls[0].arguments;
  assert.equal(event.type, 'account_approval');
  assert.deepEqual(event.data, {
    userId: pending._id,
    email: registration.email,
    username: registration.username,
  });
  const { text } = await getForm(agent, '/login');
  assert.match(
    text,
    /Registration successful! Your account is pending admin approval/
  );
  assert.equal(
    await loginError(agent, registration),
    'Your account is pending admin approval'
  );
});

const invalidUsername =
  'Username can only contain letters, numbers, and underscores and must be 3-30 characters';
const invalidEmail = 'Please enter a valid email address';
const withEmail = (email) => ({ ...registration, email });
const withUsername = (username) => ({ ...registration, username });
for (const [reason, fields, error] of [
  ['an empty submission', {}, 'All fields are required'],
  ['missing fields', { email: registration.email }, 'All fields are required'],
  [
    'mismatched passwords',
    { ...registration, confirmPassword: 'different' },
    'Passwords do not match',
  ],
  ['invalid email', withEmail('invalid'), invalidEmail],
  ['invalid username', withUsername('bad name'), invalidUsername],
  [
    'a short password',
    { ...registration, password: 'short', confirmPassword: 'short' },
    'Password must be at least 8 characters',
  ],
  ['duplicate email', withEmail(login.email), 'Email already registered'],
  ['duplicate username', withUsername('member'), 'Username already taken'],
  [
    'script markup',
    withUsername('<script>alert("xss")</script>'),
    invalidUsername,
  ],
  [
    'SQL in the email',
    withEmail("test@example.com'; DROP TABLE users;--"),
    invalidEmail,
  ],
]) {
  test(`registration rejects ${reason} without creating an account`, async (t) => {
    const { agent, users, createEvent } = setup(t);
    await submit(agent, '/register', fields, '/register');
    const { text } = await getForm(agent, '/register');
    assert.equal(text.match(/data-flash="error">([^<]+)<\/p>/)?.[1], error);
    assert.equal(users.length, 1);
    assert.equal(createEvent.mock.callCount(), 0);
  });
}

test('valid login updates activity and redirects authenticated users home', async (t) => {
  const { agent, activity, member } = setup(t);
  await submit(agent, '/login', login, '/');
  assert.deepEqual(activity, [member._id]);
  await agent.get('/login').expect(302).expect('Location', '/');
});

for (const [reason, fields] of [
  ['wrong password', { ...login, password: 'incorrect' }],
  ['unknown email', { ...login, email: 'absent@example.com' }],
]) {
  test(`login with ${reason} checks a hash and returns a generic error`, async (t) => {
    const { agent, bcrypt, activity } = setup(t);
    assert.equal(await loginError(agent, fields), 'Invalid email or password');
    assert.equal(bcrypt.compare.mock.callCount(), 1);
    assert.ok(bcrypt.compare.mock.calls[0].arguments[1]);
    assert.deepEqual(activity, []);
  });
}

test('rejected accounts cannot sign in with valid credentials', async (t) => {
  const { agent, member } = setup(t);
  member.approval_status = 'rejected';
  assert.equal(
    await loginError(agent, login),
    'Your registration was not approved'
  );
});

test('extension sign-in survives Passport session regeneration and returns to authorization', async (t) => {
  const { agent } = setup(t);
  await agent.get('/extension/auth').expect(302).expect('Location', '/login');
  await submit(agent, '/login', login, '/extension/auth');
  await agent
    .get('/extension/auth')
    .expect(200)
    .expect(/id="authorizeBtn"/);
});

test('the home page redirects anonymous users to login', async (t) => {
  await setup(t).agent.get('/').expect(302).expect('Location', '/login');
});

test('the home page exposes the signed-in profile and a fresh CSRF token without credentials', async (t) => {
  const { agent, member } = setup(t);
  await submit(agent, '/login', login, '/');
  const { text } = await agent.get('/').expect(200);
  const data = JSON.parse(text.match(/id="page-data">([^<]+)<\/script>/)[1]);
  assert.equal(data.currentUser._id, member._id);
  assert.equal(data.currentUser.username, member.username);
  assert.ok(data.csrfToken);
  assert.equal(Object.hasOwn(data.currentUser, 'hash'), false);
});

test('a session lasts across requests and stays private to its agent', async (t) => {
  const { app, agent } = setup(t);
  await submit(agent, '/login', login, '/');
  const other = request.agent(app);
  for (let n = 0; n < 3; n++) await agent.get('/').expect(200);
  await other.get('/').expect(302).expect('Location', '/login');
});

test('logout revokes access to the protected home page', async (t) => {
  const { agent } = setup(t);
  await submit(agent, '/login', login, '/');
  await agent.get('/logout').expect(302).expect('Location', '/login');
  await agent.get('/').expect(302).expect('Location', '/login');
});

test('a password version change invalidates an existing login on the next request', async (t) => {
  const { agent, member } = setup(t);
  await submit(agent, '/login', login, '/');
  member.auth_version++;
  await agent.get('/').expect(302).expect('Location', '/login');
});
