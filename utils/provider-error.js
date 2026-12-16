/**
 * Machine-readable codes for provider proxy failures, so the browser can tell
 * "MusicBrainz is busy" from "your search was malformed" from "we couldn't
 * reach it at all" without parsing messages.
 */

const PROVIDER_ERROR_CODES = Object.freeze({
  BUSY: 'PROVIDER_BUSY',
  TIMEOUT: 'PROVIDER_TIMEOUT',
  UNREACHABLE: 'PROVIDER_UNREACHABLE',
  BAD_REQUEST: 'PROVIDER_BAD_REQUEST',
  NOT_FOUND: 'PROVIDER_NOT_FOUND',
  FAILED: 'PROVIDER_FAILED',
});

const NETWORK_ERROR_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ETIMEDOUT',
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT',
]);

/**
 * @param {number} status - Upstream (or proxy-assigned) HTTP status
 * @returns {string}
 */
function providerErrorCode(status) {
  if (status === 429 || status === 503) return PROVIDER_ERROR_CODES.BUSY;
  if (status === 504) return PROVIDER_ERROR_CODES.TIMEOUT;
  if (status === 400) return PROVIDER_ERROR_CODES.BAD_REQUEST;
  if (status === 404) return PROVIDER_ERROR_CODES.NOT_FOUND;
  return PROVIDER_ERROR_CODES.FAILED;
}

/**
 * True for a failure to reach the provider at all (DNS, TCP, TLS, reset),
 * as opposed to an answer we did not like.
 * @param {any} err
 * @returns {boolean}
 */
function isNetworkError(err) {
  const code = err?.code || err?.cause?.code;
  if (code && NETWORK_ERROR_CODES.has(code))
    return err?.name !== 'TimeoutError';
  return err?.name === 'TypeError' && /fetch failed/i.test(err?.message || '');
}

module.exports = { PROVIDER_ERROR_CODES, providerErrorCode, isNetworkError };
