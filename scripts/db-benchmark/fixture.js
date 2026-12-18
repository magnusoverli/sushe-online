const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { Pool, waitForPostgres } = require('../../db/postgres');
const MigrationManager = require('../../db/migrations');

const SEED = 20261218;
const SETTINGS = {
  random_page_cost: '1.1',
  work_mem: '32MB',
  effective_cache_size: '6GB',
  shared_buffers: '2GB',
  maintenance_work_mem: '512MB',
  default_statistics_target: '100',
  effective_io_concurrency: '200',
  wal_buffers: '64MB',
  shared_preload_libraries: 'pg_stat_statements',
};

// Never accept a connection string or attach an existing database volume.
function startPostgres() {
  const password = randomUUID();
  const database = `bench_${randomUUID().replaceAll('-', '')}`;
  const id = execFileSync(
    'docker',
    [
      'run',
      '--rm',
      '-d',
      '-p',
      '127.0.0.1::5432',
      '-e',
      'POSTGRES_PASSWORD',
      '-e',
      `POSTGRES_DB=${database}`,
      'postgres:19.0-trixie',
      'postgres',
      ...Object.entries(SETTINGS).flatMap(([key, value]) => [
        '-c',
        `${key}=${value}`,
      ]),
    ],
    { encoding: 'utf8', env: { ...process.env, POSTGRES_PASSWORD: password } }
  ).trim();
  return { id, database, password };
}

async function withFixture(fixture, layout, run) {
  const { id, database, password } = startPostgres();
  const cleanup = () => execFileSync('docker', ['rm', '-f', id]);
  const interrupt = () => process.exit(130);
  process.once('exit', cleanup);
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  try {
    const address = execFileSync('docker', ['port', id, '5432/tcp'], {
      encoding: 'utf8',
    });
    const port = Number(address.split(':')[1]);
    if (!port) throw new Error('Missing disposable PostgreSQL port');
    const config = {
      host: '127.0.0.1',
      port,
      database,
      user: 'postgres',
      password,
      ssl: false,
    };
    const pool = new Pool(config);
    try {
      await waitForPostgres(pool, 15, 500);
      await new MigrationManager(pool).runMigrations();
      const metadata = await seed(pool, fixture, layout);
      await run(pool, config, metadata);
    } finally {
      await pool.end();
    }
  } finally {
    process.off('exit', cleanup);
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
    cleanup();
  }
}

async function seedCatalog(pool, albums) {
  await pool.query(
    `
    INSERT INTO albums (album_id, artist, album, country, tracks, cover_image)
    SELECT 'a' || n,
      CASE WHEN n <= 5 THEN 'The Norð Lights' ELSE left(md5(($2::int + n)::text), 12) END,
      CASE WHEN n = 1 THEN 'Winter 50%_Live'
           WHEN n <= 5 THEN 'Winter Light ' || n
           ELSE 'Record ' || n END,
      'Norway', '[{"name":"Solstice"}]'::jsonb,
      CASE WHEN n % 7 <> 0 THEN decode(md5(n::text), 'hex') END
    FROM generate_series(1,$1::int) n`,
    [albums, SEED]
  );
  await pool.query(`
    INSERT INTO album_service_mappings (album_id, service, external_album_id)
    SELECT album_id, service, service || album_id FROM albums
    CROSS JOIN unnest(ARRAY['spotify','tidal','applemusic','bandcamp']) service`);
  await pool.query(
    `
    INSERT INTO album_distinct_pairs (album_id_1, album_id_2)
    SELECT least(a,b), greatest(a,b)
    FROM (SELECT 'a' || n AS a, 'a' || (n+1) AS b FROM generate_series(1,$1::int) n) pairs`,
    [albums / 10]
  );
}

async function seedLists(pool, { users, lists, size, albums, layout, skewed }) {
  await pool.query(
    `
    INSERT INTO users (_id, username, email, hash, approval_status)
    SELECT 'u' || n, 'owner' || n, n || '@example.invalid', 'disabled',
      CASE WHEN n = $1 THEN 'pending' ELSE 'approved' END
    FROM generate_series(1,$1::int) n`,
    [users]
  );
  await pool.query(
    `
    WITH groups AS (
      INSERT INTO list_groups (_id, user_id, name, year, sort_order)
      SELECT 'g' || n, 'u' || (1 + (n-1) / 20), 'Group ' || n, 2025 - ((n-1) % 20), n
      FROM generate_series(1,$1::int) n RETURNING *
    )
    INSERT INTO lists (_id, user_id, name, year, is_main, group_id)
    SELECT 'l' || n, user_id, 'List ' || n, year, n % 20 BETWEEN 1 AND 6, id
    FROM groups JOIN generate_series(1,$1::int) n ON _id = 'g' || n`,
    [lists]
  );
  await pool.query(`INSERT INTO master_lists (year, revealed)
    SELECT year, year <> 2020 FROM generate_series(2020,2025) year`);
  // Move one list's items to its neighbour, keeping the total unchanged.
  // The first album is shared; the rest rotate through the catalogue.
  await pool.query(
    `
    INSERT INTO list_items (_id, list_id, album_id, position, comments, is_disqualified)
    SELECT n || '-' || pos, 'l' || n,
      'a' || CASE WHEN pos = 1 THEN 1 ELSE 2 + ((n-1)*$2 + pos-2) % ($3-1) END,
      pos, CASE WHEN pos = 2 THEN 'Favourite' END, pos % 31 = 0
    FROM generate_series(1,$1::int) n
    CROSS JOIN LATERAL generate_series(1, CASE
      WHEN n = 21 THEN 0 WHEN n = 22 THEN 2*$2::int
      WHEN n <= 20 AND $4::boolean THEN 10*$2 ELSE $2 END) pos
    ORDER BY CASE WHEN $5::boolean THEN pos ELSE n END, n, pos`,
    [lists, size, albums, skewed, layout === 'interleaved']
  );
}

async function seed(pool, fixture, layout) {
  const small = fixture === 'small';
  const users = small ? 4 : 60;
  const albums = small ? 1000 : 40000;
  const size = small ? 20 : 200;
  const lists = 20 * users;
  const skewed = fixture === 'skewed';
  // Control when the visibility map is populated so slow baseline runs don't
  // accidentally compare vacuumed rows to freshly inserted ones.
  await pool.query('ALTER TABLE list_items SET (autovacuum_enabled = false)');
  await seedCatalog(pool, albums);
  await seedLists(pool, { users, lists, size, albums, layout, skewed });
  await pool.query('ANALYZE');
  const { rows } = await pool.query(
    `
    SELECT current_setting('server_version') AS postgres,
      (SELECT count(*)::int FROM list_items) AS items,
      (SELECT count(*)::int FROM album_service_mappings) AS mappings,
      json_object_agg(name, current_setting(name)) AS settings
    FROM pg_settings WHERE name = ANY($1)`,
    [Object.keys(SETTINGS)]
  );
  return {
    fixture,
    layout,
    seed: SEED,
    users,
    lists,
    albums,
    node: process.version,
    ...rows[0],
  };
}

module.exports = { withFixture };
