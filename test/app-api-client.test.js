const { describe, it, beforeEach, mock } = require('node:test');
const assert = require('node:assert');

// The client reads and refreshes the CSRF token through injected accessors;
// these keep it on the fake window object so assertions can inspect it.
const withCsrf = (win) => ({
  win,
  getCsrfToken: () => win.csrfToken,
  setCsrfToken: (token) => {
    win.csrfToken = token;
  },
});

describe('app-api-client module', () => {
  let createAppApiClient;

  beforeEach(async () => {
    const module = await import('../src/js/modules/app-api-client.js');
    createAppApiClient = module.createAppApiClient;
  });

  it('adds json, csrf, and socket headers for mutating calls', async () => {
    const fetchImpl = mock.fn(async (_url, options) => ({
      ok: true,
      json: async () => ({ ok: true, headers: options.headers }),
    }));

    const client = createAppApiClient({
      getRealtimeSyncModuleInstance: () => ({
        getSocket: () => ({ id: 'sock-1' }),
      }),
      fetchImpl,
      ...withCsrf({ csrfToken: 'csrf-1', location: { href: '/' } }),
      logger: { error: () => {} },
    });

    const result = await client.apiCall('/api/test', {
      method: 'POST',
      body: JSON.stringify({ name: 'x' }),
    });

    assert.strictEqual(result.ok, true);
    const headers = fetchImpl.mock.calls[0].arguments[1].headers;
    assert.strictEqual(headers['Content-Type'], 'application/json');
    assert.strictEqual(headers['X-CSRF-Token'], 'csrf-1');
    assert.strictEqual(headers['X-Socket-ID'], 'sock-1');
  });

  it('omits json content-type for FormData bodies', async () => {
    class FakeFormData {}

    const fetchImpl = mock.fn(async () => ({
      ok: true,
      json: async () => ({}),
    }));
    const client = createAppApiClient({
      getRealtimeSyncModuleInstance: () => null,
      fetchImpl,
      ...withCsrf({ csrfToken: null, location: { href: '/' } }),
      FormDataCtor: FakeFormData,
      logger: { error: () => {} },
    });

    await client.apiCall('/api/upload', {
      method: 'POST',
      body: new FakeFormData(),
    });

    const headers = fetchImpl.mock.calls[0].arguments[1].headers;
    assert.strictEqual(headers['Content-Type'], undefined);
  });

  it('accepts a bodyless 204 when stopping Listening Room sharing', async () => {
    const json = mock.fn(async () => {
      throw new SyntaxError('Unexpected end of JSON input');
    });
    const fetchImpl = mock.fn(async () => ({ ok: true, status: 204, json }));
    const logger = { error: mock.fn() };
    const client = createAppApiClient({
      getRealtimeSyncModuleInstance: () => null,
      fetchImpl,
      ...withCsrf({ csrfToken: 'csrf-1', location: { href: '/' } }),
      logger,
    });
    assert.strictEqual(
      await client.apiCall('/api/lists/list/listening-room-share', {
        method: 'DELETE',
      }),
      null
    );
    assert.strictEqual(json.mock.callCount(), 0);
    assert.strictEqual(logger.error.mock.callCount(), 0);
    assert.strictEqual(
      fetchImpl.mock.calls[0].arguments[1].headers['X-CSRF-Token'],
      'csrf-1'
    );
  });

  it('redirects to login on non-oauth 401 responses', async () => {
    const win = { csrfToken: null, location: { href: '/app' } };
    const fetchImpl = mock.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: 'unauthorized' }),
    }));
    const client = createAppApiClient({
      getRealtimeSyncModuleInstance: () => null,
      fetchImpl,
      ...withCsrf(win),
      logger: { error: () => {} },
    });

    await assert.rejects(client.apiCall('/api/protected'), {
      code: 'SESSION_EXPIRED',
    });
    assert.strictEqual(win.location.href, '/login');
  });

  it('throws oauth errors instead of redirecting on token failure', async () => {
    const win = { csrfToken: null, location: { href: '/app' } };
    const fetchImpl = mock.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({ code: 'TOKEN_EXPIRED', error: 'token expired' }),
    }));
    const logger = { error: mock.fn() };
    const client = createAppApiClient({
      getRealtimeSyncModuleInstance: () => null,
      fetchImpl,
      ...withCsrf(win),
      logger,
    });

    await assert.rejects(() => client.apiCall('/api/protected'), {
      message: 'token expired',
    });
    assert.strictEqual(win.location.href, '/app');
    assert.strictEqual(logger.error.mock.calls.length, 1);
  });

  it('does not log expected optional service auth errors', async () => {
    const win = { csrfToken: null, location: { href: '/app' } };
    const fetchImpl = mock.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({
        code: 'NOT_AUTHENTICATED',
        service: 'spotify',
        error: 'Spotify not connected',
      }),
    }));
    const logger = { error: mock.fn() };
    const client = createAppApiClient({
      getRealtimeSyncModuleInstance: () => null,
      fetchImpl,
      ...withCsrf(win),
      logger,
    });

    await assert.rejects(() => client.apiCall('/api/spotify/playback'), {
      message: 'Spotify not connected',
    });
    assert.strictEqual(win.location.href, '/app');
    assert.strictEqual(logger.error.mock.calls.length, 0);
  });

  it('does not log confirmation-required (409) errors but still throws them with their fields', async () => {
    const win = { csrfToken: 'token', location: { href: '/app' } };
    const fetchImpl = mock.fn(async () => ({
      ok: false,
      status: 409,
      json: async () => ({
        error: 'Collection contains lists',
        requiresConfirmation: true,
        listCount: 2,
      }),
    }));
    const logger = { error: mock.fn() };
    const client = createAppApiClient({
      getRealtimeSyncModuleInstance: () => null,
      fetchImpl,
      ...withCsrf(win),
      logger,
    });

    await assert.rejects(
      () => client.apiCall('/api/groups/g1', { method: 'DELETE' }),
      (error) => {
        assert.strictEqual(error.message, 'Collection contains lists');
        assert.strictEqual(error.status, 409);
        assert.strictEqual(error.requiresConfirmation, true);
        assert.strictEqual(error.listCount, 2);
        return true;
      }
    );
    // Expected, caller-handled control flow — must not be logged as a failure.
    assert.strictEqual(logger.error.mock.calls.length, 0);
  });

  it('redirects instead of parsing HTML login responses as JSON', async () => {
    const win = { csrfToken: null, location: { href: '/app' } };
    const fetchImpl = mock.fn(async () => ({
      ok: true,
      status: 200,
      redirected: true,
      url: 'http://localhost/login',
      headers: { get: () => 'text/html; charset=utf-8' },
      json: async () => {
        throw new Error('should not parse html as json');
      },
    }));
    const logger = { error: mock.fn() };
    const client = createAppApiClient({
      getRealtimeSyncModuleInstance: () => null,
      fetchImpl,
      ...withCsrf(win),
      logger,
    });

    await assert.rejects(client.apiCall('/admin/restore/restore_1/status'), {
      code: 'SESSION_EXPIRED',
    });
    assert.strictEqual(win.location.href, '/login');
    assert.strictEqual(logger.error.mock.calls.length, 0);
  });
});
