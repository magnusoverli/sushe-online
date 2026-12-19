const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Client } = require('pg');
const { withDatabase } = require('../../config/database-connection');
const { createStatsService } = require('../../services/stats-service');
const aliases = require('../../db/migrations/migrations/085_index_artist_alias_source_album');
const cleanup = require('../../db/migrations/migrations/086_remove_redundant_indexes');
const albumIndexes = require('../../db/migrations/migrations/098_album_lookup_indexes');
const candidateChanges = require('../../db/migrations/migrations/099_duplicate_candidate_changes');
const {
  createDuplicateCandidates,
} = require('../../services/duplicate-candidates');

async function verifyCandidateUpgrade(client) {
  await client.query(`
    ALTER TABLE albums ADD COLUMN id serial PRIMARY KEY, ADD COLUMN artist text DEFAULT 'Artist',
      ADD COLUMN album text DEFAULT 'Title', ADD COLUMN cover_image bytea;
  `);
  await candidateChanges.up(client);
  const read = createDuplicateCandidates({
    db: { raw: (sql, args) => client.query(sql, args) },
  });
  assert.equal((await read())[0].album_id, 'new');
  await client.query('BEGIN');
  await client.query("UPDATE albums SET artist='Rolled back'");
  await client.query('ROLLBACK');
  assert.equal((await read())[0].artist, 'Artist');
  await client.query("UPDATE albums SET album_id='renamed', album='Different'");
  assert.equal((await read())[0].album_id, 'renamed');
  await client.query('UPDATE albums SET id=10');
  assert.deepEqual(
    (await read()).map((row) => row.id),
    [10]
  );
  await client.query('TRUNCATE albums CASCADE');
  assert.deepEqual(await read(), []);
  await candidateChanges.down(client);
}

test('upgrade preserves custom indexes, cascades and stats on populated tables', async () => {
  const name = `upgrade_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${name}`);
    const db = new Client(withDatabase(process.env.DATABASE_URL, name));
    try {
      await db.connect();
      await db.query(`
        CREATE TABLE users (_id text, email text UNIQUE, username text UNIQUE, role text, last_activity date, created_at date);
        CREATE INDEX idx_users_email ON users(email);
        CREATE INDEX idx_users_username ON users(lower(username));
        CREATE TABLE albums (album_id text UNIQUE);
        CREATE TABLE artist_service_aliases (source_album_id text REFERENCES albums(album_id) ON UPDATE CASCADE);
        CREATE TABLE lists (user_id text, updated_at date);
        CREATE TABLE list_items (album_id text);
        INSERT INTO albums VALUES ('old');
        INSERT INTO artist_service_aliases VALUES ('old');
        INSERT INTO list_items VALUES ('a'), ('b'), ('b'), (NULL), ('');
      `);
      await db.query('BEGIN');
      await aliases.up(db);
      await cleanup.up(db);
      await db.query('ROLLBACK');
      const indexes = async () =>
        (
          await db.query(`SELECT to_regclass('idx_users_email') IS NOT NULL AS redundant,
          to_regclass('idx_users_username') IS NOT NULL AS custom,
          to_regclass('idx_artist_service_aliases_source_album_id') IS NOT NULL AS added`)
        ).rows[0];
      assert.deepEqual(await indexes(), {
        redundant: true,
        custom: true,
        added: false,
      });
      await aliases.up(db);
      await cleanup.up(db);
      assert.deepEqual(await indexes(), {
        redundant: false,
        custom: true,
        added: true,
      });
      await db.query("INSERT INTO users(email) VALUES ('unique')");
      await assert.rejects(
        db.query("INSERT INTO users(email) VALUES ('unique')"),
        { code: '23505' }
      );
      await db.query(
        "UPDATE albums SET album_id = 'new' WHERE album_id = 'old'"
      );
      assert.equal(
        (await db.query('SELECT source_album_id FROM artist_service_aliases'))
          .rows[0].source_album_id,
        'new'
      );
      const stats = createStatsService({
        db: { raw: (sql, params) => db.query(sql, params) },
      });
      assert.equal((await stats.getPublicStats()).totalAlbums, 2);
      assert.equal((await stats.getAdminStats()).totalAlbums, 2);
      await db.query(`
        ALTER TABLE list_items ADD COLUMN list_id text;
        CREATE INDEX idx_list_items_album_id ON list_items(album_id);
        CREATE INDEX idx_list_items_album_batch ON list_items(lower(album_id));
        CREATE INDEX idx_albums_lookup ON albums(album_id) WHERE album_id IS NOT NULL;
        CREATE UNIQUE INDEX idx_albums_album_id_unique ON albums(album_id)
          WHERE album_id IS NOT NULL AND album_id <> '';
      `);
      await db.query('BEGIN');
      await db.query(
        'ALTER TABLE albums DROP CONSTRAINT albums_album_id_key CASCADE'
      );
      await albumIndexes.up(db);
      const present = async (name) =>
        (
          await db.query('SELECT to_regclass($1) IS NOT NULL AS present', [
            name,
          ])
        ).rows[0].present;
      assert.ok(await present('idx_albums_album_id_unique'));
      await db.query('ROLLBACK');
      await albumIndexes.up(db);
      assert.ok(await present('idx_list_items_album_list'));
      assert.ok(await present('idx_list_items_album_batch'));
      for (const index of [
        'idx_list_items_album_id',
        'idx_albums_lookup',
        'idx_albums_album_id_unique',
      ])
        assert.equal(await present(index), false);
      await assert.rejects(db.query("INSERT INTO albums VALUES ('new')"), {
        code: '23505',
      });
      await verifyCandidateUpgrade(db);
    } finally {
      await db.end();
      await admin.query(`DROP DATABASE ${name}`);
    }
  } finally {
    await admin.end();
  }
});
