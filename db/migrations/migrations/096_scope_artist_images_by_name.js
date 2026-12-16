// The old cache has no record of which name produced a match or a miss.
// Rebuild it lazily rather than attributing unverified rows to any name.
async function up(pool) {
  await pool.query(`
    TRUNCATE artist_images;
    ALTER TABLE artist_images
      DROP CONSTRAINT artist_images_pkey,
      ADD COLUMN name_key TEXT NOT NULL,
      ADD PRIMARY KEY (artist_mbid, name_key);
  `);
}

async function down(pool) {
  await pool.query(`
    TRUNCATE artist_images;
    ALTER TABLE artist_images
      DROP CONSTRAINT artist_images_pkey,
      DROP COLUMN name_key,
      ADD PRIMARY KEY (artist_mbid);
  `);
}

module.exports = { up, down };
