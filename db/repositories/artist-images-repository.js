/**
 * Data access for the artist_images cache (migration 095).
 * @param {import('../types').DbFacade} db
 */
function createArtistImagesRepository(db) {
  /**
   * @param {string} mbid
   * @returns {Promise<{ imageUrl: string|null, source: string|null, checkedAt: Date }|null>}
   */
  async function find(mbid) {
    const result = await db.raw(
      `SELECT image_url, source, checked_at
         FROM artist_images
        WHERE artist_mbid = $1`,
      [mbid]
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
   * @param {string} mbid
   * @param {{ imageUrl: string|null, source: string|null }} image
   */
  async function save(mbid, { imageUrl, source }) {
    await db.raw(
      `INSERT INTO artist_images (artist_mbid, image_url, source, checked_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (artist_mbid) DO UPDATE
         SET image_url = EXCLUDED.image_url,
             source = EXCLUDED.source,
             checked_at = EXCLUDED.checked_at`,
      [mbid, imageUrl, source]
    );
  }

  return { find, save };
}

module.exports = { createArtistImagesRepository };
