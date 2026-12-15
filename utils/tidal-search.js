/**
 * TIDAL v2 search: request URL and result ids.
 *
 * Around July/August 2026 TIDAL moved the search query out of the path:
 * `GET /v2/searchResults/{query}/relationships/albums` now answers 400
 * INVALID_RESOURCE_ID. The current form is
 * `GET /v2/searchResults?filter[query]={query}&include=albums`, and the hits
 * are the ordered relationship list of the one search-result resource
 * (`data[0].relationships.albums.data`). The `included` array is not in
 * relevance order, so ids are read from the relationship list.
 *
 * Pure helpers: no I/O.
 *
 * @module utils/tidal-search
 */

const TIDAL_API_BASE = 'https://openapi.tidal.com/v2';

/**
 * @param {string} query - free-text search
 * @param {'albums'|'tracks'} type - result type to include
 * @param {string} countryCode - two-letter country code
 * @returns {string}
 */
function buildTidalSearchUrl(query, type, countryCode) {
  const params = new URLSearchParams({
    'filter[query]': query,
    countryCode,
    include: type,
  });
  return `${TIDAL_API_BASE}/searchResults?${params.toString()}`;
}

/**
 * Result ids in relevance order. Accepts `data` as the documented
 * one-element array or as a single resource object.
 *
 * @param {Object} body - parsed JSON:API response
 * @param {'albums'|'tracks'} type
 * @returns {string[]}
 */
function readTidalSearchIds(body, type) {
  const data = body?.data;
  const resource = Array.isArray(data) ? data[0] : data;
  const hits = resource?.relationships?.[type]?.data;
  if (!Array.isArray(hits)) return [];
  return hits.map((hit) => hit?.id).filter(Boolean);
}

/**
 * A relationship list (`/albums/{id}/relationships/items?include=items`)
 * holds bare identifiers ({ id, type, meta }); the titles are on the
 * matching `included` resources. Join them so callers can match by title.
 *
 * @param {Object} body - parsed JSON:API response
 * @returns {Array<Object>} identifiers with `attributes` added when known
 */
function withIncludedAttributes(body) {
  const refs = Array.isArray(body?.data) ? body.data : [];
  const included = new Map(
    (Array.isArray(body?.included) ? body.included : []).map((r) => [
      `${r?.type}:${r?.id}`,
      r,
    ])
  );
  return refs.map((ref) => {
    const full = included.get(`${ref?.type}:${ref?.id}`);
    return full?.attributes ? { ...ref, attributes: full.attributes } : ref;
  });
}

module.exports = {
  TIDAL_API_BASE,
  buildTidalSearchUrl,
  readTidalSearchIds,
  withIncludedAttributes,
};
