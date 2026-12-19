const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Client } = require('pg');
const migration = require('../../db/migrations/migrations/100_require_list_group');

async function incompatibleKeys(client) {
  const { rows } = await client.query(`
    SELECT c.conname, a.attname FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid
      AND a.attnum = ANY(COALESCE(c.confdelsetcols, c.conkey))
    WHERE c.connamespace = 'public'::regnamespace AND c.contype = 'f'
      AND c.confdeltype = 'n' AND a.attnotnull`);
  return rows;
}

test('required keys never use ON DELETE SET NULL; owner deletion still cascades', async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  const user = randomUUID();
  await client.connect();
  try {
    await client.query('BEGIN');
    assert.deepEqual(await incompatibleKeys(client), []);
    await client.query(
      "INSERT INTO users(_id,email,username,hash) VALUES ($1,$1,$1,'test')",
      [user]
    );
    await client.query(
      "INSERT INTO list_groups(_id,user_id,name) VALUES ($1,$1,'Collection')",
      [user]
    );
    await client.query(
      "INSERT INTO lists(_id,user_id,name,group_id) SELECT $1,$1,'List',id FROM list_groups WHERE _id=$1",
      [user]
    );
    await client.query('SAVEPOINT deletion');
    await assert.rejects(
      client.query('DELETE FROM list_groups WHERE _id=$1', [user]),
      { code: '23503' }
    );
    await client.query('ROLLBACK TO deletion');
    await client.query('DELETE FROM users WHERE _id=$1', [user]);
    for (const table of ['lists', 'list_groups'])
      assert.equal(
        (await client.query(`SELECT 1 FROM ${table} WHERE user_id=$1`, [user]))
          .rowCount,
        0
      );
  } finally {
    await client.query('ROLLBACK');
    await client.end();
  }
});

test('list group migration restores and repairs the legacy delete action in isolation', async () => {
  const { withFreshSchema } = require('../../scripts/database/scratch');
  await withFreshSchema(async (pool) => {
    await migration.down(pool);
    assert.deepEqual(await incompatibleKeys(pool), [
      { conname: 'lists_group_id_fkey', attname: 'group_id' },
    ]);
    await migration.up(pool);
    assert.deepEqual(await incompatibleKeys(pool), []);
  });
});
