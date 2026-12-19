/**
 * Year lock service.
 *
 * Provides functions to check if a year is locked and validate mutations.
 */

const {
  YEAR_LOCKED,
  setManualLock,
  setLockSchedule,
  readYearLocks,
} = require('../db/year-locks');

function createYearLock(deps = {}) {
  const logger = deps.logger || require('../utils/logger');
  const TransactionAbort =
    deps.TransactionAbort || require('../db/transaction').TransactionAbort;
  const { LOCK_NAMESPACES, acquireTransactionLocks } =
    deps.advisoryLocks || require('../db/advisory-locks');

  function asQueryable(queryable) {
    if (queryable && typeof queryable.raw === 'function') return queryable;
    if (queryable && typeof queryable.query === 'function') {
      return { raw: (sql, params) => queryable.query(sql, params) };
    }
    throw new Error(
      'year-lock: expected DbFacade.raw() or transaction client.query()'
    );
  }

  async function isYearLocked(queryable, year, opts = {}) {
    if (!year) return false;

    const failOpen = opts.failOpen !== false;

    try {
      const db = asQueryable(queryable);
      const result = await db.raw(
        `SELECT ${YEAR_LOCKED} AS locked FROM master_lists WHERE year = $1`,
        [year],
        { name: 'year-lock-check', retryable: true }
      );

      return result.rows.length > 0 && result.rows[0].locked === true;
    } catch (err) {
      logger.error('Error checking year lock status', {
        error: err.message,
        year,
      });

      if (failOpen) {
        return false;
      }

      throw new TransactionAbort(503, {
        error: `Cannot verify year lock status for ${year}`,
        code: 'YEAR_LOCK_CHECK_FAILED',
        yearLocked: true,
        year,
      });
    }
  }

  async function acquireYearLocks(client, years) {
    await acquireTransactionLocks(client, LOCK_NAMESPACES.YEAR, years);
  }

  /** @param {{locked: boolean} | {lockAt: string | null}} change */
  async function updateYearLock(db, year, change) {
    await db.withTransaction(async (client) => {
      await acquireYearLocks(client, [year]);
      if ('locked' in change) {
        await setManualLock(client, year, change.locked);
        return;
      }
      if (!(await setLockSchedule(client, year, change.lockAt))) {
        await validateYearNotLocked(client, year, 'change the lock schedule');
        throw new TransactionAbort(400, {
          error: 'Choose a future date and time.',
        });
      }
    });
  }

  async function getYearLocks(db) {
    const rows = await readYearLocks(db);
    const years = [];
    const schedules = [];
    let nextLockInMs = null;
    for (const row of rows) {
      if (row.locked) years.push(row.year);
      else {
        schedules.push({ year: row.year, lockAt: row.lock_at });
        const delay = row.lock_at - row.checked_at;
        nextLockInMs = Math.min(nextLockInMs ?? Infinity, delay);
      }
    }
    return { years, schedules, nextLockInMs };
  }

  async function validateYearNotLocked(queryable, year, operation) {
    if (!year) return;

    const locked = await isYearLocked(queryable, year, { failOpen: false });
    if (locked) {
      throw new TransactionAbort(403, {
        error: `Cannot ${operation}: Year ${year} is locked`,
        code: 'YEAR_LOCKED',
        yearLocked: true,
        year,
      });
    }
  }

  async function isMainListLocked(queryable, year, isMain) {
    if (!year || !isMain) return false;
    return await isYearLocked(queryable, year);
  }

  async function validateMainListNotLocked(queryable, year, isMain, operation) {
    if (!year || !isMain) return;

    const locked = await isYearLocked(queryable, year, { failOpen: false });
    if (locked) {
      throw new TransactionAbort(403, {
        error: `Cannot ${operation}: Main list for year ${year} is locked`,
        code: 'YEAR_LOCKED',
        yearLocked: true,
        year,
      });
    }
  }

  return {
    acquireYearLocks,
    updateYearLock,
    getYearLocks,
    isYearLocked,
    validateYearNotLocked,
    isMainListLocked,
    validateMainListNotLocked,
  };
}

const defaultInstance = createYearLock();

module.exports = { createYearLock, ...defaultInstance };
