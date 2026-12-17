// The AOTY reveal ceremony is gone, so nothing records who has seen it.
async function up(pool) {
  await pool.query('DROP TABLE IF EXISTS aggregate_list_views');
}

async function down(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS aggregate_list_views (
      user_id TEXT NOT NULL REFERENCES users(_id) ON DELETE CASCADE,
      year INTEGER NOT NULL,
      viewed_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (user_id, year)
    );
    CREATE INDEX IF NOT EXISTS idx_aggregate_list_views_year
    ON aggregate_list_views(year);
  `);
}

module.exports = { up, down };
