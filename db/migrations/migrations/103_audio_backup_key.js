// The database dump carries the installation key across hosts. Never expose it
// in the library or admin settings responses.
module.exports = {
  async up(client) {
    await client.query(
      'ALTER TABLE audio_settings ADD COLUMN backup_key bytea NOT NULL DEFAULT gen_random_bytes(32)'
    );
  },
  async down(client) {
    await client.query('ALTER TABLE audio_settings DROP COLUMN backup_key');
  },
};
