// A transaction can start before the deadline and wait for a year lock.
// Use the time of the check, not the transaction's start time.
const YEAR_LOCKED =
  'master_lists.locked IS TRUE OR COALESCE(master_lists.lock_at <= statement_timestamp(), FALSE)';

/**
 * @param {import('pg').PoolClient} client
 * @param {number} year
 * @param {boolean} locked
 */
async function setManualLock(client, year, locked) {
  await client.query(
    `INSERT INTO master_lists (year, locked) VALUES ($1, $2)
     ON CONFLICT (year) DO UPDATE SET
       locked = EXCLUDED.locked, lock_at = NULL, updated_at = NOW()`,
    [year, locked]
  );
}

/**
 * @param {import('pg').PoolClient} client
 * @param {number} year
 * @param {string|null} lockAt
 */
async function setLockSchedule(client, year, lockAt) {
  // A stale edit or cancellation must never reopen a year after the cutoff.
  const result = await client.query(
    `INSERT INTO master_lists (year, lock_at)
     SELECT $1, $2::timestamptz
     WHERE $2::timestamptz IS NULL OR $2 > statement_timestamp()
     ON CONFLICT (year) DO UPDATE SET
       lock_at = EXCLUDED.lock_at, updated_at = NOW()
     WHERE NOT (${YEAR_LOCKED})
     RETURNING lock_at`,
    [year, lockAt]
  );
  return result.rows.length > 0;
}

/** @param {import('./types').DbFacade} db */
async function readYearLocks(db) {
  const { rows } = await db.raw(
    `SELECT year, ${YEAR_LOCKED} AS locked, lock_at, statement_timestamp() AS checked_at
     FROM master_lists WHERE locked IS TRUE OR lock_at IS NOT NULL
     ORDER BY year DESC`
  );
  return rows;
}

/**
 * @param {import('pg').PoolClient} client
 * @param {number[]} years
 */
async function findLockedYears(client, years) {
  const { rows } = await client.query(
    `SELECT year FROM master_lists WHERE year = ANY($1::int[]) AND (${YEAR_LOCKED})`,
    [years]
  );
  return new Set(rows.map((row) => row.year));
}

module.exports = {
  YEAR_LOCKED,
  setManualLock,
  setLockSchedule,
  readYearLocks,
  findLockedYears,
};
