const { createBoundedFetch } = require('./bounded-fetch');
const { RequestQueue } = require('./concurrent-request-queue');
const { callerSignal } = require('./outbound-lifecycle');
const { createRateBudget } = require('./rate-budget');
const { SUSHE_USER_AGENT } = require('./musicbrainz-helpers');

// Search and lookup share Apple's allowance across every caller in this process.
// Artwork CDN downloads do not consume Search API slots.
const sharedBudget = createRateBudget({
  name: 'iTunes',
  limit: 20,
  windowMs: 60 * 1000,
});
const sharedQueue = new RequestQueue(5);
const MAX_BUDGET_WAIT_MS = 2000;

/**
 * @param {{fetch?: Function, budget?: {acquire: Function}, queue?: {add: Function}, timeoutMs?: number}} [deps]
 */
function createItunesFetch({
  fetch,
  budget = sharedBudget,
  queue = sharedQueue,
  timeoutMs,
} = {}) {
  const transport = createBoundedFetch({ fetch, timeoutMs });
  /** @param {string} url @param {RequestInit} [options] */
  return async function itunesFetch(url, options = {}) {
    const parent = options.signal || callerSignal();
    const headers = new Headers(options.headers);
    headers.set('User-Agent', SUSHE_USER_AGENT);
    headers.set('Accept', 'application/json');
    return queue.add(
      async (signal = parent) => {
        // Charge only work that actually reaches the front of the queue.
        signal?.throwIfAborted();
        await budget.acquire({ maxWaitMs: MAX_BUDGET_WAIT_MS, signal });
        return transport(url, { ...options, headers, signal });
      },
      { signal: parent }
    );
  };
}

module.exports = { createItunesFetch };
