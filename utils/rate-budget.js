/**
 * Sliding-window request budget for providers that limit calls per minute
 * rather than concurrency (the iTunes Search API allows ~20 a minute for the
 * whole server). A caller waits for the next free slot up to `maxWaitMs`;
 * when the wait would be longer it is refused at once, so the caller can move
 * on to another source instead of hanging.
 */

class RateBudgetExceededError extends Error {
  /** @param {string} name @param {number} retryAfterMs */
  constructor(name, retryAfterMs) {
    super(`${name} request budget exhausted`);
    this.name = 'RateBudgetExceededError';
    this.code = 'PROVIDER_BUSY';
    this.status = 503;
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * @param {{
 *   name: string,
 *   limit: number,
 *   windowMs: number,
 *   now?: () => number,
 *   setTimeout?: Function,
 *   clearTimeout?: Function,
 * }} options
 */
function createRateBudget({
  name,
  limit,
  windowMs,
  now = Date.now,
  setTimeout: setTimer = setTimeout,
  clearTimeout: clearTimer = clearTimeout,
}) {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new TypeError('Rate budget limit must be a positive integer');
  }
  // Start times of granted slots, plus slots promised to waiting callers.
  const granted = [];

  function prune(at) {
    while (granted.length && granted[0] <= at - windowMs) granted.shift();
  }

  /** When the next slot frees up, given everything already granted. */
  function nextSlotAt(at) {
    prune(at);
    if (granted.length < limit) return at;
    return granted[granted.length - limit] + windowMs;
  }

  /**
   * Reserve a slot, waiting at most `maxWaitMs` for it.
   * @param {{ maxWaitMs?: number, signal?: AbortSignal }} [options]
   * @returns {Promise<void>}
   */
  function acquire({ maxWaitMs = 0, signal } = {}) {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const at = now();
    const slotAt = nextSlotAt(at);
    const waitMs = slotAt - at;
    if (waitMs > maxWaitMs) {
      return Promise.reject(new RateBudgetExceededError(name, waitMs));
    }
    granted.push(slotAt);
    granted.sort((a, b) => a - b);
    if (waitMs <= 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const release = () => {
        const index = granted.indexOf(slotAt);
        if (index !== -1) granted.splice(index, 1);
      };
      const onAbort = () => {
        clearTimer(timer);
        release();
        reject(signal.reason);
      };
      const timer = setTimer(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, waitMs);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  return { acquire };
}

module.exports = { createRateBudget, RateBudgetExceededError };
