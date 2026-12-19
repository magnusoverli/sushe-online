// @ts-check
/**
 * Shared JSDoc typedefs for the DB layer.
 *
 * Runtime no-op — this file only exists so that other modules can reference
 * its typedefs via `@typedef` imports for editor tooltips and `// @ts-check`.
 *
 * Raw PostgreSQL rows are generated in schema/database.d.ts. Mapped objects
 * are defined by the repository or mapper that returns them.
 *
 * @typedef {NonNullable<ReturnType<typeof import('./schema/users').mapUserRow>>} User
 */

/**
 * Options for PgDatastore.raw / .withClient / .withTransaction.
 * @typedef {Object} QueryOpts
 * @property {string} [name]        Prepared-statement name (enables pg's plan cache).
 * @property {boolean} [retryable]  Retry on transient errors (serialization,
 *                                  deadlock, connection loss) via withRetry.
 *                                  Only set to true for idempotent statements.
 */

/**
 * Options for PgDatastore.withTransaction.
 * @typedef {Object} TransactionOpts
 * @property {boolean} [retryable]  Retry the whole transaction on 40001/40P01.
 * @property {'READ UNCOMMITTED'|'READ COMMITTED'|'REPEATABLE READ'|'SERIALIZABLE'} [isolation]
 */

/**
 * Canonical DB facade — the shape of the tableless `db` export from
 * `db/index.js` and the datastore instances passed through `deps.db`.
 * @typedef {Object} DbFacade
 * @property {(sql: string, params?: any[], opts?: QueryOpts) => Promise<import('pg').QueryResult>} raw
 * @property {(callback: (client: import('pg').PoolClient) => Promise<*>, opts?: { retryable?: boolean }) => Promise<*>} withClient
 * @property {(callback: (client: import('pg').PoolClient) => Promise<*>, opts?: TransactionOpts) => Promise<*>} withTransaction
 */

module.exports = {};
