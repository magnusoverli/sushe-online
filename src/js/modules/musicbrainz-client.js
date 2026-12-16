/**
 * Browser client for the server's MusicBrainz proxy.
 *
 * Turns every failure into a ProviderRequestError with a `kind`, so the
 * add-album modal can tell the user what actually went wrong, and retries a
 * request once when the connection itself dropped (iOS Safari reports a
 * reused keep-alive socket closing under it as "Load failed").
 */

export const FAILURE_KINDS = Object.freeze({
  BUSY: 'busy',
  TIMEOUT: 'timeout',
  NETWORK: 'network',
  BAD_QUERY: 'bad-query',
  SESSION: 'session',
  UNAVAILABLE: 'unavailable',
});

const MESSAGES = Object.freeze({
  [FAILURE_KINDS.BUSY]: 'MusicBrainz is busy right now. Try again in a moment.',
  [FAILURE_KINDS.TIMEOUT]: 'MusicBrainz took too long to answer. Try again.',
  [FAILURE_KINDS.NETWORK]:
    "Couldn't reach SuShe. Check your connection and try again.",
  [FAILURE_KINDS.BAD_QUERY]:
    "MusicBrainz couldn't handle that search. Try different words.",
  [FAILURE_KINDS.SESSION]:
    'Your session has expired. Reload the page and sign in again.',
  [FAILURE_KINDS.UNAVAILABLE]:
    "MusicBrainz isn't answering properly right now. Try again shortly.",
});

const NETWORK_RETRY_DELAY_MS = 300;

export class ProviderRequestError extends Error {
  /**
   * @param {string} kind - One of FAILURE_KINDS
   * @param {{ status?: number, code?: string, cause?: unknown }} [details]
   */
  constructor(kind, { status, code, cause } = {}) {
    super(MESSAGES[kind] || MESSAGES[FAILURE_KINDS.UNAVAILABLE]);
    this.name = 'ProviderRequestError';
    this.kind = kind;
    this.status = status;
    this.code = code;
    if (cause !== undefined) this.cause = cause;
  }
}

/**
 * @param {number} status
 * @param {string|undefined} code - `code` from the proxy's JSON error body
 * @returns {string}
 */
export function failureKindForStatus(status, code) {
  if (code === 'PROVIDER_BUSY' || status === 429 || status === 503)
    return FAILURE_KINDS.BUSY;
  if (code === 'PROVIDER_TIMEOUT' || status === 504)
    return FAILURE_KINDS.TIMEOUT;
  if (code === 'PROVIDER_UNREACHABLE') return FAILURE_KINDS.UNAVAILABLE;
  if (status === 401) return FAILURE_KINDS.SESSION;
  if (status === 400) return FAILURE_KINDS.BAD_QUERY;
  return FAILURE_KINDS.UNAVAILABLE;
}

/**
 * The text to show for a failed provider request.
 * @param {unknown} error
 * @returns {string}
 */
export function providerFailureMessage(error) {
  if (error instanceof ProviderRequestError) return error.message;
  return MESSAGES[FAILURE_KINDS.UNAVAILABLE];
}

function isAbort(error, signal) {
  return signal?.aborted || error?.name === 'AbortError';
}

async function readErrorCode(response) {
  try {
    const body = await response.json();
    return typeof body?.code === 'string' ? body.code : undefined;
  } catch {
    return undefined;
  }
}

/**
 * @param {{
 *   proxyUrl?: string,
 *   fetchImpl?: typeof fetch,
 *   wait?: (ms: number) => Promise<void>,
 * }} [deps]
 */
export function createMusicBrainzClient({
  proxyUrl = '/api/proxy/musicbrainz',
  fetchImpl = (...args) => globalThis.fetch(...args),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  async function send(url, signal) {
    try {
      return await fetchImpl(url, { credentials: 'same-origin', signal });
    } catch (error) {
      // fetch() reports a connection that dropped before any answer as a
      // TypeError; anything else is not ours to retry.
      if (isAbort(error, signal) || error?.name !== 'TypeError') throw error;
      // One quiet retry.
      await wait(NETWORK_RETRY_DELAY_MS);
      if (signal?.aborted) throw signal.reason ?? error;
      try {
        return await fetchImpl(url, { credentials: 'same-origin', signal });
      } catch (retryError) {
        if (isAbort(retryError, signal)) throw retryError;
        throw new ProviderRequestError(FAILURE_KINDS.NETWORK, {
          cause: retryError,
        });
      }
    }
  }

  /**
   * @param {string} endpoint - MusicBrainz path and query, relative to /ws/2/
   * @param {'high'|'normal'|'low'} [priority]
   * @param {AbortSignal|null} [signal]
   * @returns {Promise<any>} Parsed JSON, with a non-enumerable _providerCache
   */
  async function fetchJson(endpoint, priority = 'normal', signal = null) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const url = `${proxyUrl}?endpoint=${encodeURIComponent(endpoint)}&priority=${priority}`;
    const response = await send(url, signal);
    if (!response.ok) {
      const code = await readErrorCode(response);
      throw new ProviderRequestError(
        failureKindForStatus(response.status, code),
        { status: response.status, code }
      );
    }
    let data;
    try {
      data = await response.json();
    } catch (error) {
      if (isAbort(error, signal)) throw error;
      throw new ProviderRequestError(FAILURE_KINDS.UNAVAILABLE, {
        cause: error,
      });
    }
    if (!data || typeof data !== 'object' || data.error || data.errors) {
      throw new ProviderRequestError(FAILURE_KINDS.UNAVAILABLE);
    }
    Object.defineProperty(data, '_providerCache', {
      value: response.headers?.get('X-Provider-Cache'),
    });
    return data;
  }

  return { fetchJson };
}
