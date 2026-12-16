/**
 * Data access for the artist_images cache (migrations 095 and 096).
 * @param {import('../types').DbFacade} db
 */
function createArtistImagesRepository(db) {
  /**
   * @param {{mbid: string, nameKey: string}} identity
   * @returns {Promise<{ imageUrl: string|null, source: string|null, checkedAt: Date }|null>}
   */
  async function find({ mbid, nameKey }) {
    const result = await db.raw(
      `SELECT image_url, source, checked_at
         FROM artist_images
        WHERE artist_mbid = $1 AND name_key = $2`,
      [mbid, nameKey]
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      imageUrl: row.image_url,
      source: row.source,
      checkedAt: row.checked_at,
    };
  }

  /**
   * @param {{mbid: string, nameKey: string}} identity
   * @param {{ imageUrl: string|null, source: string|null }} image
   */
  async function save({ mbid, nameKey }, { imageUrl, source }) {
    await db.raw(
      `INSERT INTO artist_images (artist_mbid, name_key, image_url, source, checked_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (artist_mbid, name_key) DO UPDATE
         SET image_url = EXCLUDED.image_url,
             source = EXCLUDED.source,
             checked_at = EXCLUDED.checked_at`,
      [mbid, nameKey, imageUrl, source]
    );
  }

  return { find, save };
}

module.exports = { createArtistImagesRepository };
