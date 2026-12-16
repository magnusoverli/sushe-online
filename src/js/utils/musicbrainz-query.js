/**
 * Builders for MusicBrainz search requests.
 *
 * MusicBrainz search takes a Lucene query. Text a user types has to be escaped
 * first, or names such as "AC/DC" or "Sunn O)))" are read as query syntax
 * (MusicBrainz API / Search: "you'll need to escape characters special to
 * Lucene. This is in addition to any URL encoding").
 */

const LUCENE_SPECIAL = /[+\-&|!(){}[\]^"~*?:\\/]/g;

export const ARTIST_SEARCH_LIMIT = 20;
export const ALBUM_SEARCH_LIMIT = 20;

/** Keep only albums and EPs; `type=` is a browse filter that search ignores. */
const ALBUM_OR_EP = '(primarytype:album OR primarytype:ep)';

/**
 * Escape Lucene query syntax so the text is matched literally.
 * @param {string} text
 * @returns {string}
 */
export function escapeLuceneText(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(LUCENE_SPECIAL, '\\$&');
}

/**
 * @param {string} query - Artist name as typed
 * @returns {string} MusicBrainz endpoint (relative to /ws/2/)
 */
export function artistSearchEndpoint(query) {
  const lucene = escapeLuceneText(query);
  return `artist/?query=${encodeURIComponent(lucene)}&fmt=json&limit=${ARTIST_SEARCH_LIMIT}`;
}

/**
 * @param {string} query - Album title as typed
 * @returns {string} MusicBrainz endpoint (relative to /ws/2/)
 */
export function albumSearchEndpoint(query) {
  const lucene = `(${escapeLuceneText(query)}) AND ${ALBUM_OR_EP}`;
  return `release-group/?query=${encodeURIComponent(lucene)}&fmt=json&limit=${ALBUM_SEARCH_LIMIT}`;
}

/**
 * The display name MusicBrainz credits a release to, joined with its own
 * join phrases ("A & B", "A feat. B") rather than a plain comma list.
 * @param {Array<{ name?: string, joinphrase?: string, artist?: { name?: string } }>} credits
 * @returns {string}
 */
export function formatArtistCredit(credits) {
  if (!Array.isArray(credits) || credits.length === 0) return 'Unknown Artist';
  return credits
    .map((credit, index) => {
      const name = credit?.name || credit?.artist?.name || 'Unknown Artist';
      const isLast = index === credits.length - 1;
      const join = isLast ? '' : credit?.joinphrase || ', ';
      return `${name}${join}`;
    })
    .join('')
    .trim();
}
