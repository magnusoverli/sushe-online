// Per-user choice between the classic interface and the opt-in Gothic
// Precision interface. Existing and new users stay on the classic one.
module.exports = {
  async up(pool) {
    await pool.query(`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS ui_variant TEXT NOT NULL DEFAULT 'classic'
    `);
  },

  async down(pool) {
    await pool.query(`
      ALTER TABLE users
      DROP COLUMN IF EXISTS ui_variant
    `);
  },
};
