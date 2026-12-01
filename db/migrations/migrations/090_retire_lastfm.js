const { calculateAffinity } = require('../../../utils/affinity-calculator');

async function up(client) {
  // Rebuild from the saved source snapshots, including accounts that are no
  // longer linked to any provider. No remote requests during upgrade/restore.
  let afterId = 0;
  for (;;) {
    const { rows } = await client.query(
      `SELECT id, top_artists, top_genres, top_countries, spotify_top_artists,
              artist_countries
       FROM user_preferences WHERE id > $1 ORDER BY id LIMIT 100`,
      [afterId]
    );
    if (!rows.length) break;
    for (const row of rows) {
      const internal = {
        topArtists: row.top_artists,
        topGenres: row.top_genres,
        topCountries: row.top_countries,
      };
      const spotify = row.spotify_top_artists;
      const affinity = calculateAffinity(internal, spotify);
      const artists = new Set(
        [
          ...(internal.topArtists || []),
          ...(spotify?.short_term || []),
          ...(spotify?.medium_term || []),
          ...(spotify?.long_term || []),
        ].map((artist) => artist.name)
      );
      const countries = Object.fromEntries(
        Object.entries(row.artist_countries || {}).filter(([name]) =>
          artists.has(name)
        )
      );
      await client.query(
        `UPDATE user_preferences SET artist_affinity = $2, genre_affinity = $3,
           country_affinity = $4, artist_countries = $5 WHERE id = $1`,
        [
          row.id,
          JSON.stringify(affinity.artistAffinity),
          JSON.stringify(affinity.genreAffinity),
          JSON.stringify(affinity.countryAffinity),
          countries,
        ]
      );
    }
    afterId = rows[rows.length - 1].id;
  }

  await client.query(`
    DELETE FROM album_service_mappings WHERE service = 'lastfm';
    DELETE FROM artist_service_aliases WHERE service = 'lastfm';
    DROP TABLE user_album_stats;
    ALTER TABLE users DROP COLUMN lastfm_auth, DROP COLUMN lastfm_username;
    ALTER TABLE user_preferences
      DROP COLUMN lastfm_top_artists, DROP COLUMN lastfm_top_albums,
      DROP COLUMN lastfm_artist_tags, DROP COLUMN lastfm_total_scrobbles,
      DROP COLUMN lastfm_synced_at;
  `);
}

module.exports = { up, irreversible: true };
