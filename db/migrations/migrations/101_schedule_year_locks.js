module.exports = {
  async up(client) {
    await client.query(
      'ALTER TABLE master_lists ADD COLUMN lock_at timestamptz'
    );
  },

  async down(client) {
    // Preserve effective locks when reverting to the manual-only schema.
    await client.query(`
      UPDATE master_lists SET locked = TRUE WHERE lock_at <= statement_timestamp();
      ALTER TABLE master_lists DROP COLUMN lock_at;
    `);
  },
};
