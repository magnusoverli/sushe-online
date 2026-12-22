module.exports = {
  async up(client) {
    await client.query(`
      CREATE TABLE audio_settings (
        singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
        quota_mb integer NOT NULL DEFAULT 5000 CHECK (quota_mb BETWEEN 0 AND 1000000)
      );
      INSERT INTO audio_settings DEFAULT VALUES;
      CREATE TABLE audio_tracks (
        id uuid PRIMARY KEY,
        user_id text NOT NULL REFERENCES users(_id) ON DELETE CASCADE,
        album_id text NOT NULL REFERENCES albums(album_id) ON UPDATE CASCADE,
        disc integer NOT NULL,
        position integer NOT NULL,
        title text NOT NULL,
        duration_ms integer NOT NULL,
        bytes integer NOT NULL,
        UNIQUE(user_id, album_id, disc, position)
      );
      CREATE INDEX audio_tracks_album ON audio_tracks(album_id);
      ALTER TABLE albums ADD COLUMN tracks_contributed boolean NOT NULL DEFAULT false;
      CREATE TABLE audio_removals (id uuid PRIMARY KEY);
      CREATE FUNCTION queue_audio_removal() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO audio_removals(id) VALUES(OLD.id);
        RETURN OLD;
      END $$;
      CREATE TRIGGER audio_removal AFTER DELETE OR UPDATE OF id ON audio_tracks
      FOR EACH ROW EXECUTE FUNCTION queue_audio_removal();
    `);
  },
  async down(client) {
    await client.query(`
      DROP TABLE audio_tracks, audio_settings, audio_removals;
      DROP FUNCTION queue_audio_removal();
      ALTER TABLE albums DROP COLUMN tracks_contributed;
    `);
  },
};
