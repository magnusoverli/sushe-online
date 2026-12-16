const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  providerErrorCode,
  isNetworkError,
  PROVIDER_ERROR_CODES: CODES,
} = require('../utils/provider-error');

describe('provider error codes', () => {
  it('maps upstream statuses to codes the browser can act on', () => {
    assert.equal(providerErrorCode(429), CODES.BUSY);
    assert.equal(providerErrorCode(503), CODES.BUSY);
    assert.equal(providerErrorCode(504), CODES.TIMEOUT);
    assert.equal(providerErrorCode(400), CODES.BAD_REQUEST);
    assert.equal(providerErrorCode(404), CODES.NOT_FOUND);
    assert.equal(providerErrorCode(500), CODES.FAILED);
  });

  it('recognises failures to reach a provider, but not timeouts', () => {
    assert.equal(
      isNetworkError(
        Object.assign(new TypeError('fetch failed'), {
          cause: { code: 'ECONNRESET' },
        })
      ),
      true
    );
    assert.equal(isNetworkError(new TypeError('fetch failed')), true);
    assert.equal(
      isNetworkError(
        Object.assign(new Error('Request timeout'), {
          name: 'TimeoutError',
          code: 'ETIMEDOUT',
        })
      ),
      false
    );
    assert.equal(isNetworkError(new Error('Invalid JSON')), false);
    assert.equal(isNetworkError(null), false);
  });
});
