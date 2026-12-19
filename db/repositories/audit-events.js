/**
 * Completed actions belong in history; they have no pending action or notification.
 * @param {import('pg').PoolClient} client
 * @param {{type: string, title: string, adminUserId: string|null, data: object}} event
 */
async function recordAuditEvent(client, { type, title, adminUserId, data }) {
  await client.query(
    `INSERT INTO admin_events
       (event_type, title, data, status, resolved_at, resolved_by, resolved_via)
     VALUES ($1, $2, $3, 'resolved', NOW(), $4, 'web')`,
    [type, title, JSON.stringify(data), adminUserId]
  );
}

module.exports = { recordAuditEvent };
