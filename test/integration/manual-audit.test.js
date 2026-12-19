const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PgDatastore, Pool } = require('../../db/postgres');
const { createAggregateAudit } = require('../../services/aggregate-audit');

async function withAudit(run) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  const audit = createAggregateAudit({ db: new PgDatastore(pool) });
  const admin = randomUUID();
  const manual = `manual-${randomUUID()}`;
  const canonical = randomUUID();
  try {
    await pool.query(
      "INSERT INTO users(_id,email,username,hash,role) VALUES ($1,$1,$1,'test','admin')",
      [admin]
    );
    const type = await run({ pool, audit, admin, manual, canonical });
    const { rows } = await pool.query(
      'SELECT * FROM admin_events WHERE resolved_by=$1',
      [admin]
    );
    assert.equal(rows.length, 1);
    const [event] = rows;
    assert.equal(event.event_type, type);
    assert.equal(event.status, 'resolved');
    assert.equal(event.resolved_via, 'web');
    assert.ok(event.resolved_at && event.title);
    assert.equal(event.data.albumId ?? event.data.manualAlbumId, manual);
  } finally {
    await pool.query('DELETE FROM admin_events WHERE resolved_by=$1', [admin]);
    await pool.query('DELETE FROM users WHERE _id=$1', [admin]);
    await pool.query('DELETE FROM albums WHERE album_id IN ($1,$2)', [
      manual,
      canonical,
    ]);
    await pool.end();
  }
}

test('manual merge rolls back on an invalid actor and records successful merges once', () =>
  withAudit(async ({ pool, audit, admin, manual, canonical }) => {
    await pool.query(
      'INSERT INTO albums(album_id,artist,album) VALUES ($1,$1,$1),($2,$2,$2)',
      [manual, canonical]
    );
    const merge = (adminUserId) =>
      audit.mergeManualAlbum(manual, canonical, { adminUserId });
    await assert.rejects(merge(randomUUID()), { code: '23503' });
    const exists = async () =>
      (await pool.query('SELECT 1 FROM albums WHERE album_id=$1', [manual]))
        .rowCount;
    assert.equal(await exists(), 1);
    await merge(admin);
    assert.equal(await exists(), 0);
    return 'manual_album_merged';
  }));

test('orphan cleanup and its history event commit together', () =>
  withAudit(async ({ pool, audit, admin, manual }) => {
    // Model pre-FK orphan data on this connection only.
    await pool.query(
      'CREATE TEMP TABLE list_items (album_id text, list_id text)'
    );
    await pool.query(
      "INSERT INTO list_groups(_id,user_id,name) VALUES ($1,$1,'Collection')",
      [admin]
    );
    await pool.query(
      "INSERT INTO lists(_id,user_id,name,group_id) SELECT $1,$1,'Demo',id FROM list_groups WHERE _id=$1",
      [admin]
    );
    await pool.query('INSERT INTO list_items VALUES ($1,$2)', [manual, admin]);
    await assert.rejects(audit.deleteOrphanedReferences(manual, randomUUID()), {
      code: '23503',
    });
    const result = await audit.deleteOrphanedReferences(manual, admin);
    assert.equal(result.deletedListItems, 1);
    assert.equal(result.affectedLists[0].listId, admin);
    assert.equal((await pool.query('SELECT 1 FROM list_items')).rowCount, 0);
    return 'orphaned_album_deleted';
  }));
