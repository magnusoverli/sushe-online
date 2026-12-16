const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { createMigrationPool } = require('../../db/migration-policy');
const MigrationManager = require('../../db/migrations');
const initialSchema = require('../../db/migrations/migrations/001_initial_schema');
const reconcileColumns = require('../../db/migrations/migrations/091_reconcile_initial_column_definitions');
const artistImages = require('../../db/migrations/migrations/095_add_artist_images');
const scopeImages = require('../../db/migrations/migrations/096_scope_artist_images_by_name');
const {
  createArtistImagesRepository,
} = require('../../db/repositories/artist-images-repository');

test('096 isolates artist image hits, misses and render retries after upgrading the old cache', async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  const schema = `images_${randomUUID().replaceAll('-', '')}`;
  const mbid = randomUUID();
  const repo = createArtistImagesRepository({ raw: client.query.bind(client) });
  const first = { mbid, nameKey: 'first' };
  const second = { mbid, nameKey: 'second' };
  const fallback = { mbid, nameKey: '' };
  try {
    await client.query('BEGIN');
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET LOCAL search_path TO ${schema}`);
    await artistImages.up(client);
    await client.query('INSERT INTO artist_images (artist_mbid) VALUES ($1)', [
      mbid,
    ]);
    await scopeImages.up(client);
    assert.equal(await repo.find(fallback), null);
    await repo.save(first, { imageUrl: 'first.jpg', source: 'deezer' });
    await repo.save(second, { imageUrl: null, source: null });
    await repo.save(fallback, { imageUrl: 'other.jpg', source: 'wikidata' });
    await repo.save(first, { imageUrl: 'updated.jpg', source: 'deezer' });
    assert.equal((await repo.find(first)).imageUrl, 'updated.jpg');
    assert.equal((await repo.find(second)).imageUrl, null);
    assert.equal((await repo.find(fallback)).imageUrl, 'other.jpg');
    await scopeImages.down(client);
    await client.query('INSERT INTO artist_images (artist_mbid) VALUES ($1)', [
      mbid,
    ]);
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  }
});

test('091 restores legacy column definitions without rewriting existing rows', async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  const schema = `columns_${randomUUID().replaceAll('-', '')}`;
  const definitions = () =>
    client.query(
      `SELECT table_name, column_name, is_nullable, column_default
       FROM information_schema.columns WHERE table_schema = $1
       ORDER BY table_name, ordinal_position`,
      [schema]
    );
  try {
    await client.query('BEGIN');
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET LOCAL search_path TO ${schema}`);
    await initialSchema.up(client);
    const expected = (await definitions()).rows;
    await client.query(`
      ALTER TABLE users ALTER email DROP NOT NULL, ALTER username DROP NOT NULL,
        ALTER hash DROP NOT NULL, ALTER accent_color DROP DEFAULT,
        ALTER date_format DROP DEFAULT, ALTER time_format DROP DEFAULT,
        ALTER created_at DROP DEFAULT, ALTER updated_at DROP DEFAULT;
      ALTER TABLE lists ALTER created_at DROP DEFAULT, ALTER updated_at DROP DEFAULT;
      ALTER TABLE list_items ALTER position DROP NOT NULL,
        ALTER created_at DROP DEFAULT, ALTER updated_at DROP DEFAULT;
      ALTER TABLE albums ALTER artist DROP NOT NULL, ALTER album DROP NOT NULL,
        ALTER created_at DROP DEFAULT, ALTER updated_at DROP DEFAULT;
      INSERT INTO users (_id, username, hash) VALUES ('legacy', 'legacy', 'fixture');
      SAVEPOINT before_reconciliation;
    `);
    await assert.rejects(reconcileColumns.up(client), { code: '23502' });
    await client.query('ROLLBACK TO before_reconciliation');
    await client.query("UPDATE users SET email = 'fixture@example.test'");
    await reconcileColumns.up(client);
    assert.deepEqual((await definitions()).rows, expected);
    assert.deepEqual(
      (await client.query('SELECT email, created_at FROM users')).rows,
      [{ email: 'fixture@example.test', created_at: null }]
    );
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  }
});

test(
  'dedicated migration policy survives runtime deadlines, serializes and rejects drift',
  { timeout: 15000 },
  async () => {
    assert.ok(process.env.DATABASE_URL);
    const schema = `migration_${randomUUID().replaceAll('-', '')}`;
    const directory = await fs.mkdtemp(
      path.join(os.tmpdir(), 'migration-policy-')
    );
    const admin = new Pool({ connectionString: process.env.DATABASE_URL });
    const url = new URL(process.env.DATABASE_URL);
    url.searchParams.set('options', `-c search_path=${schema}`);
    const env = {
      NODE_ENV: 'production',
      MIGRATION_DATABASE_URL: url.toString(),
      MIGRATION_STATEMENT_TIMEOUT_MS: '2000',
      MIGRATION_LOCK_TIMEOUT_MS: '2000',
    };
    const pools = [createMigrationPool(env), createMigrationPool(env)];
    const runtime = new Pool({
      connectionString: url.toString(),
      statement_timeout: 25,
      query_timeout: 100,
    });
    try {
      await admin.query(`CREATE SCHEMA ${schema}`);
      const file = path.join(directory, '001_fixture.js');
      await fs.writeFile(
        file,
        "module.exports={up:async c=>{await c.query('SELECT pg_sleep(0.15)');await c.query('CREATE TABLE proof(id int)')},down:async c=>{await c.query('DROP TABLE proof')}};"
      );
      const managers = pools.map((pool) => {
        const m = new MigrationManager(pool);
        m.migrationsDir = directory;
        return m;
      });
      await assert.rejects(runtime.query('SELECT pg_sleep(0.15)'), {
        code: '57014',
      });
      await Promise.all(managers.map((manager) => manager.runMigrations()));
      assert.equal(
        Number(
          (await pools[0].query('SELECT COUNT(*) FROM schema_migrations'))
            .rows[0].count
        ),
        1
      );
      await fs.appendFile(file, '\n// unapproved historical modification');
      await assert.rejects(managers[0].validateSchema(), /checksum mismatch/);
      await fs.writeFile(
        path.join(directory, '002_failure.js'),
        "module.exports={up:async c=>{await c.query('CREATE TABLE rolled_back(id int)');throw new Error('synthetic failure')}};"
      );
      // Restore the immutable fixture before testing transactional failure.
      await fs.writeFile(
        file,
        "module.exports={up:async c=>{await c.query('SELECT pg_sleep(0.15)');await c.query('CREATE TABLE proof(id int)')},down:async c=>{await c.query('DROP TABLE proof')}};"
      );
      await assert.rejects(managers[0].runMigrations(), /synthetic failure/);
      assert.equal(
        (await pools[0].query("SELECT to_regclass('rolled_back') AS name"))
          .rows[0].name,
        null
      );
      await managers[1].rollbackLastMigration();
      assert.equal(
        (await pools[0].query("SELECT to_regclass('proof') AS name")).rows[0]
          .name,
        null
      );
    } finally {
      await Promise.all([...pools, runtime].map((pool) => pool.end()));
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await admin.end();
      await fs.rm(directory, { recursive: true, force: true });
    }
  }
);
