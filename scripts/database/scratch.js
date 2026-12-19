const { randomUUID } = require('node:crypto');
const { Client, Pool } = require('pg');
const { withDatabase } = require('../../config/database-connection');
const MigrationManager = require('../../db/migrations');
const { requirePostgres19 } = require('../../db/server-version');

// DATABASE_URL supplies the server and credentials only. Never apply migrations
// or test fixtures to an existing application or recovery database.
async function withFreshSchema(run) {
  const url = process.env.DATABASE_URL;
  if (!url || process.env.NODE_ENV === 'production')
    throw new Error('Specify a development/test DATABASE_URL with CREATEDB');
  const database = `sushe_check_${randomUUID().replaceAll('-', '')}`;
  const admin = new Client({ connectionString: url });
  const pool = new Pool({ ...withDatabase(url, database), max: 1 });
  await admin.connect();
  try {
    await requirePostgres19(admin);
    await admin.query(`CREATE DATABASE ${database} TEMPLATE template0`);
    try {
      const { rows } = await pool.query('SELECT current_database() AS name');
      if (rows[0].name !== database)
        throw new Error('Refusing to migrate outside the scratch database');
      await new MigrationManager(pool).runMigrations();
      await run(pool);
    } finally {
      await pool.end();
      await admin.query(`DROP DATABASE ${database}`);
    }
  } finally {
    await admin.end();
  }
}

module.exports = { withFreshSchema };
