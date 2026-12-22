/**
 * Track Resolution Service
 *
 * Resolves track lists for albums using MusicBrainz as primary source
 * with iTunes and Deezer as fallbacks.
 *
 * Uses dependency injection via createTrackResolutionService(deps) factory.
 *
 * @module services/track-resolution-service
 */

const { normalizeForExternalApi } = require('../utils/normalization');
const { createTrackLookups } = require('./track-lookups');
const { firstTrackList } = require('../utils/track-fallbacks');
const {
  SUSHE_USER_AGENT,
  selectBestRelease,
  extractTracksFromMedia,
} = require('../utils/musicbrainz-helpers');

const MBID_REGEX =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/**
 * @param {string} val
 * @returns {boolean}
 */
function looksLikeMBID(val) {
  return MBID_REGEX.test(val || '');
}

/**
 * Sanitize a string for external API search queries.
 * Strips diacritics, removes brackets and punctuation.
 *
 * @param {string} str
 * @returns {string}
 */
function sanitizeForSearch(str = '') {
  return normalizeForExternalApi(str)
    .replace(/[()[\]{}]/g, '')
    .replace(/[.,!?]/g, '');
}

/**
 * @param {Object} [deps]
 * @param {Function} [deps.fetch] - Fetch implementation (defaults to globalThis.fetch)
 * @param {Function} [deps.itunesFetch] - Budgeted iTunes transport
 * @param {Function} [deps.mbFetch] - MusicBrainz rate-limited fetch.
 *   Required at runtime for every MusicBrainz-backed lookup.
 * @param {Object} [deps.logger] - Logger instance
 * @returns {Object} Track resolution service methods
 */
function createTrackResolutionService(deps = {}) {
  const mbFetch = deps.mbFetch;
  const logger = deps.logger || require('../utils/logger');

  const headers = { 'User-Agent': SUSHE_USER_AGENT };

  const { fetchItunesTracks, fetchDeezerTracks } = createTrackLookups(deps, {
    selectItunesId: (results) => results[0].collectionId,
    selectDeezerId: (results) => results?.[0]?.id,
    formatResult: (tracks, source, id) => ({
      tracks,
      releaseId: `${source}:${id}`,
    }),
    onItunesError(err) {
      if (err.code !== 'PROVIDER_BUSY')
        logger.error('iTunes fallback error', { error: err.message });
    },
    onDeezerError: (err) =>
      logger.error('Deezer fallback error', { error: err.message }),
  });

  /**
   * Run iTunes and Deezer fallbacks in parallel, returning first success.
   * @param {string} artistClean
   * @param {string} albumClean
   * @returns {Promise<{ tracks: Array, releaseId: string } | null>}
   */
  async function runFallbacks(artistClean, albumClean) {
    return firstTrackList([
      fetchItunesTracks(artistClean, albumClean),
      fetchDeezerTracks(artistClean, albumClean),
    ]);
  }

  /**
   * Search MusicBrainz for release groups matching a query.
   * @param {string} query - MusicBrainz search query
   * @returns {Promise<Array>}
   */
  async function searchReleaseGroups(query) {
    const url =
      `https://musicbrainz.org/ws/2/release-group/?query=${encodeURIComponent(query)}` +
      `&type=album|ep&fmt=json&limit=10`;
    const resp = await mbFetch(url, { headers });
    if (!resp.ok) {
      throw new Error(`MusicBrainz search responded ${resp.status}`);
    }
    const data = await resp.json();
    return data['release-groups'] || [];
  }

  /**
   * Search MusicBrainz to find a release group or direct release ID
   * for a given artist/album combination.
   *
   * @param {string} artist - Original artist name
   * @param {string} album - Original album name
   * @param {string} artistClean - Sanitized artist name
   * @param {string} albumClean - Sanitized album name
   * @returns {Promise<{ releaseGroupId: string|null, directReleaseId: string|null }>}
   */
  async function findReleaseGroupId(artist, album, artistClean, albumClean) {
    let releaseGroupId = null;
    let directReleaseId = null;

    let groups = await searchReleaseGroups(
      `release:${albumClean} AND artist:${artistClean}`
    );
    if (!groups.length && (albumClean !== album || artistClean !== artist)) {
      groups = await searchReleaseGroups(
        `release:${album} AND artist:${artist}`
      );
    }

    if (!groups.length) {
      // Fallback: try release search instead of release-group
      const relUrl =
        `https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(`${albumClean} ${artistClean}`)}` +
        `&fmt=json&limit=10`;
      const relResp = await mbFetch(relUrl, { headers });
      if (relResp.ok) {
        const relData = await relResp.json();
        const releases = relData.releases || [];
        if (releases.length) {
          releaseGroupId = releases[0]['release-group']?.id || null;
          directReleaseId = releases[0].id;
        }
      }
    } else {
      // Prefer Album over Single/EP
      const typeOrder = { Album: 0, EP: 1, Single: 2 };
      const sortedGroups = [...groups].sort((a, b) => {
        const aOrder = typeOrder[a['primary-type'] || 'Other'] ?? 3;
        const bOrder = typeOrder[b['primary-type'] || 'Other'] ?? 3;
        return aOrder - bOrder;
      });
      releaseGroupId = sortedGroups[0].id;
    }

    return { releaseGroupId, directReleaseId };
  }

  /**
   * Fetch MusicBrainz releases by direct release ID or release group ID.
   *
   * @param {string|null} directReleaseId
   * @param {string|null} releaseGroupId
   * @returns {Promise<Array|null>} Array of releases or null if none found
   */
  async function fetchReleasesData(directReleaseId, releaseGroupId) {
    if (directReleaseId) {
      const mbUrl =
        `https://musicbrainz.org/ws/2/release/${directReleaseId}` +
        `?inc=recordings&fmt=json`;
      const resp = await mbFetch(mbUrl, { headers });
      if (!resp.ok) {
        throw new Error(`MusicBrainz responded ${resp.status}`);
      }
      const data = await resp.json();
      return [data];
    }

    const mbUrl =
      `https://musicbrainz.org/ws/2/release?release-group=${releaseGroupId}` +
      `&inc=recordings&fmt=json&limit=100`;
    const resp = await mbFetch(mbUrl, { headers });
    if (!resp.ok) {
      throw new Error(`MusicBrainz responded ${resp.status}`);
    }
    const data = await resp.json();
    if (!data.releases || !data.releases.length) {
      return null;
    }
    return data.releases;
  }

  /**
   * Resolve a track list for an album.
   *
   * Strategy:
   * 1. If MBID provided, use it directly
   * 2. Otherwise search MusicBrainz by artist+album
   * 3. Fall back to release search if release-group search fails
   * 4. Fall back to iTunes/Deezer if MusicBrainz has no results
   *
   * @param {Object} params
   * @param {string} [params.id] - MusicBrainz release group ID
   * @param {string} [params.artist] - Artist name
   * @param {string} [params.album] - Album name
   * @returns {Promise<{ tracks: Array, releaseId: string } | { error: Object }>}
   */
  async function resolveTracks({ id, artist, album }) {
    if (!id && (!artist || !album)) {
      return {
        error: { status: 400, message: 'id or artist/album query required' },
      };
    }

    const artistClean = sanitizeForSearch(artist);
    const albumClean = sanitizeForSearch(album);

    let releaseGroupId = id;
    let directReleaseId = null;

    // If the ID is not a valid MBID, search for it
    if (!looksLikeMBID(releaseGroupId)) {
      if (!artist || !album) {
        return {
          error: { status: 400, message: 'artist and album are required' },
        };
      }

      const found = await findReleaseGroupId(
        artist,
        album,
        artistClean,
        albumClean
      );
      releaseGroupId = found.releaseGroupId;
      directReleaseId = found.directReleaseId;

      if (!releaseGroupId && !directReleaseId) {
        const fb = await runFallbacks(artistClean, albumClean);
        if (fb) return fb;
        return { error: { status: 404, message: 'Release group not found' } };
      }
    }

    // Fetch releases from MusicBrainz
    const releasesData = await fetchReleasesData(
      directReleaseId,
      releaseGroupId
    );
    if (!releasesData) {
      const fb = await runFallbacks(artistClean, albumClean);
      if (fb) return fb;
      return { error: { status: 404, message: 'No releases found' } };
    }

    const best = selectBestRelease(releasesData);

    if (!best || !best.media) {
      const fb = await runFallbacks(artistClean, albumClean);
      if (fb) return fb;
      return { error: { status: 404, message: 'No suitable release found' } };
    }

    const tracks = extractTracksFromMedia(best.media);

    if (!tracks.length) {
      const fb = await runFallbacks(artistClean, albumClean);
      if (fb) return fb;
      return { error: { status: 404, message: 'No tracks available' } };
    }

    return { tracks, releaseId: best.id };
  }

  return {
    resolveTracks,
    fetchItunesTracks,
    fetchDeezerTracks,
    runFallbacks,
    searchReleaseGroups,
  };
}

module.exports = {
  createTrackResolutionService,
};
