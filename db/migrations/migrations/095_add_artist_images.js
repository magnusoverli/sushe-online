const logger = require('../../../utils/logger');

/**
 * Cache of resolved artist pictures, keyed by MusicBrainz artist ID, so each
 * artist is looked up once for every user instead of once per browser visit.
 * image_url is NULL when no source had a picture (a cached miss).
 */
async function up(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS artist_images (
      artist_mbid UUID PRIMARY KEY,
      image_url TEXT,
      source TEXT,
      checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (source IS NULL OR source IN ('deezer', 'wikidata'))
    )
  `);
  logger.info('Created artist_images table', {
    migration: '095_add_artist_images',
  });
}

async function down(pool) {
  await pool.query('DROP TABLE IF EXISTS artist_images');
}

module.exports = { up, down };
