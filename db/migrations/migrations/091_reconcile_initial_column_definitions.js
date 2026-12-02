// Migration 001 used CREATE TABLE IF NOT EXISTS. Sites with existing tables
// could record it without acquiring the defaults and constraints of a new site.
async function up(client) {
  await client.query(`
    ALTER TABLE users
      ALTER COLUMN email SET NOT NULL,
      ALTER COLUMN username SET NOT NULL,
      ALTER COLUMN hash SET NOT NULL,
      ALTER COLUMN accent_color SET DEFAULT '#dc2626',
      ALTER COLUMN date_format SET DEFAULT 'MM/DD/YYYY',
      ALTER COLUMN time_format SET DEFAULT '24h',
      ALTER COLUMN created_at SET DEFAULT NOW(),
      ALTER COLUMN updated_at SET DEFAULT NOW();
    ALTER TABLE lists
      ALTER COLUMN created_at SET DEFAULT NOW(),
      ALTER COLUMN updated_at SET DEFAULT NOW();
    ALTER TABLE list_items
      ALTER COLUMN position SET NOT NULL,
      ALTER COLUMN created_at SET DEFAULT NOW(),
      ALTER COLUMN updated_at SET DEFAULT NOW();
    ALTER TABLE albums
      ALTER COLUMN artist SET NOT NULL,
      ALTER COLUMN album SET NOT NULL,
      ALTER COLUMN created_at SET DEFAULT NOW(),
      ALTER COLUMN updated_at SET DEFAULT NOW();
  `);
}

// Dropping these constraints on rollback would weaken already-correct sites.
module.exports = { up, irreversible: true };
