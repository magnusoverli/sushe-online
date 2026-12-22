const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const registerApi = require('../routes/api');
const { createAuthService } = require('../services/auth-service');
const { responseCache } = require('../middleware/response-cache');

test('API service dependencies see broadcasts installed after route registration', (t) => {
  t.after(() => responseCache.shutdown());
  const app = express();
  const db = { raw: assert.fail };
  require('../routes/api/albums');
  const albumRoutes = t.mock.method(
    require.cache[require.resolve('../routes/api/albums')],
    'exports'
  );
  registerApi(app, {
    db,
    crypto: require('node:crypto'),
    authService: createAuthService({ db }),
    userService: {},
    ensureAuthAPI: assert.fail,
    csrfProtection: assert.fail,
  });

  // WebSockets start after the routes and their services have been created.
  const broadcast = { albumMetadataUpdated: t.mock.fn() };
  app.locals.broadcast = broadcast;
  const [, deps] = albumRoutes.mock.calls[0].arguments;
  assert.equal(deps.app?.locals.broadcast, broadcast);
});
