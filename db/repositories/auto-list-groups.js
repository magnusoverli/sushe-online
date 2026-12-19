/**
 * @typedef {import('../schema/database').ListGroupsRow} GroupRow
 * @typedef {{groupInternalId: GroupRow['id'], groupExternalId: GroupRow['_id'], year: GroupRow['year']}} GroupIdentity
 */

/**
 * Caller holds the user-scoped transaction lock for sort-order allocation.
 * @param {import('pg').PoolClient | import('pg').Pool} client
 * @param {string} externalId
 * @param {string} userId
 * @param {number|null} year
 * @returns {Promise<GroupIdentity>}
 */
async function findOrInsertAutoGroup(client, externalId, userId, year) {
  const target =
    year === null
      ? '(user_id, name)'
      : '(user_id, year) WHERE year IS NOT NULL';
  const { rows } = await client.query(
    `INSERT INTO list_groups (_id, user_id, name, year, sort_order, created_at, updated_at)
     VALUES ($1, $2, $3, $4,
       COALESCE((SELECT MAX(sort_order) + 1 FROM list_groups WHERE user_id = $2), 0),
       NOW(), NOW())
     ON CONFLICT ${target} DO SELECT
     RETURNING id AS "groupInternalId", _id AS "groupExternalId", year`,
    [externalId, userId, year === null ? 'Uncategorized' : String(year), year]
  );
  return rows[0];
}

/**
 * @param {import('pg').PoolClient} client
 * @param {string} userId
 * @param {string} groupExternalId
 * @returns {Promise<GroupIdentity|null>}
 */
async function findOwnedGroup(client, userId, groupExternalId) {
  if (typeof groupExternalId !== 'string' || !groupExternalId) return null;
  const { rows } = await client.query(
    `SELECT id AS "groupInternalId", _id AS "groupExternalId", year
     FROM list_groups WHERE _id = $1 AND user_id = $2`,
    [groupExternalId, userId]
  );
  return rows[0] ?? null;
}

module.exports = { findOrInsertAutoGroup, findOwnedGroup };
