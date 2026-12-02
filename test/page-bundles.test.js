/**
 * Tests for small page-bundle helpers: page data, login validation and
 * service worker cleanup.
 */
const { describe, it, mock } = require('node:test');
const assert = require('node:assert');

describe('readPageData', () => {
  const docWith = (text) => ({
    getElementById: (id) =>
      id === 'page-data' && text !== null ? { textContent: text } : null,
  });

  it('parses the JSON page-data block', async () => {
    const { readPageData } = await import('../src/js/modules/page-data.js');
    assert.deepStrictEqual(readPageData(docWith('{"year":2031}')), {
      year: 2031,
    });
  });

  it('returns {} when the block is missing or invalid', async () => {
    const { readPageData } = await import('../src/js/modules/page-data.js');
    assert.deepStrictEqual(readPageData(docWith(null)), {});
    assert.deepStrictEqual(readPageData(docWith('not json')), {});
    assert.deepStrictEqual(readPageData(docWith('null')), {});
  });
});

describe('login form', () => {
  it('validates email addresses', async () => {
    const { isValidEmail } = await import('../src/js/auth/login-form.js');
    assert.strictEqual(isValidEmail('a@b.co'), true);
    assert.strictEqual(isValidEmail('a@b'), false);
    assert.strictEqual(isValidEmail('a b@c.de'), false);
    assert.strictEqual(isValidEmail(''), false);
  });

  it('does nothing on pages without a login form', async () => {
    const { initLoginForm } = await import('../src/js/auth/login-form.js');
    assert.strictEqual(initLoginForm({ getElementById: () => null }), false);
  });
});

describe('unregisterServiceWorkers', () => {
  it('unregisters every leftover registration', async () => {
    const { unregisterServiceWorkers } =
      await import('../src/js/auth/service-worker-cleanup.js');
    const registrations = [
      { unregister: mock.fn() },
      { unregister: mock.fn() },
    ];
    const log = mock.method(console, 'log', () => {});
    unregisterServiceWorkers({
      serviceWorker: { getRegistrations: async () => registrations },
    });
    await new Promise((resolve) => setImmediate(resolve));
    log.mock.restore();
    assert.deepStrictEqual(
      registrations.map((r) => r.unregister.mock.callCount()),
      [1, 1]
    );
  });

  it('is a no-op without service worker support', async () => {
    const { unregisterServiceWorkers } =
      await import('../src/js/auth/service-worker-cleanup.js');
    assert.doesNotThrow(() => unregisterServiceWorkers({}));
    assert.doesNotThrow(() => unregisterServiceWorkers(undefined));
  });
});
