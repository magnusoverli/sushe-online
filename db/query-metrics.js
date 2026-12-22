// @ts-check
const metrics = require('../utils/metrics');

/**
 * Some environments only install a subset of the database recorders.
 * @param {'recordDbRetry'|'recordDbRetryExhausted'|'recordDbError'|'recordDbSlowQuery'|'observeDbTransaction'} name
 * @param {...unknown} args
 */
function callMetric(name, ...args) {
  const record = metrics[name];
  if (typeof record === 'function') {
    /** @type {(...values: unknown[]) => void} */ (record)(...args);
  }
}

module.exports = { callMetric };
