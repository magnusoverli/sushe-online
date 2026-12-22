/**
 * Track Fetch Queue
 *
 * Asynchronously fetches album track lists in the background to avoid
 * blocking the main album-adding flow. Uses the existing RequestQueue
 * pattern for controlled concurrency.
 *
 * Fetches tracks from Deezer and iTunes APIs (simpler and faster than
 * MusicBrainz for background operations).
 */

const { RequestQueue } = require('../utils/request-queue');
const { createTrackLookups } = require('./track-lookups');
const { firstTrackList } = require('../utils/track-fallbacks');
const logger = require('../utils/logger');
const { normalizeForExternalApi } = require('../utils/normalization');
const { selectBestCandidate } = require('../utils/entity-matching');
const { ensureDb } = require('../db/postgres');
const { publishAlbumMetadataUpdate } = require('./album-metadata-publisher');

/**
 * Pick the result whose album/artist best matches the request, falling back to
 * the first result when nothing scores confidently. This lifts iTunes/Deezer
 * from blind take-first-result to scored selection without ever doing worse
 * than before.
 */
function pickBestOrFirst(results, artist, album, getArtist, getAlbum) {
  if (!Array.isArray(results) || results.length === 0) return null;
  const { best, isConfident } = selectBestCandidate({
    target: { artist, album },
    candidates: results,
    getArtist,
    getAlbum,
  });
  return isConfident ? best.candidate : results[0];
}
const {
  incQueueItems,
  incQueueItemsProcessed,
  incQueueItemsFailed,
} = require('../utils/metrics');

/**
 * Sanitize search query string for API requests
 * Now uses normalizeForExternalApi for consistent diacritic handling
 * @param {string} str - String to sanitize
 * @returns {string} - Sanitized string
 */
function sanitizeQuery(str = '') {
  // Use centralized normalization then remove extra punctuation
  return normalizeForExternalApi(str)
    .replace(/[()[\]{}]/g, '')
    .replace(/[.,!?]/g, '')
    .replace(/\s{2,}/g, ' ');
}

/**
 * Factory function to create a TrackFetchQueue with dependency injection
 *
 * @param {Object} [deps] - Dependencies
 * @param {import("../db/types").DbFacade} [deps.db] - Canonical datastore
 * @param {Function} [deps.fetch] - Fetch function (for testing)
 * @param {Function} [deps.itunesFetch] - Budgeted iTunes transport
 * @param {number} [deps.maxConcurrent] - Max concurrent fetches (default: 2)
 * @param {Object} [deps.logger] - Logger instance (defaults to utils/logger)
 * @param {InstanceType<typeof import("../middleware/response-cache").ResponseCache>} [deps.responseCache] - Response cache to invalidate for affected users
 * @param {Object} [deps.broadcast] - WebSocket broadcast helpers
 * @returns {Object} - TrackFetchQueue instance
 */
function createTrackFetchQueue(deps = {}) {
  const maxConcurrent = deps.maxConcurrent || 2;
  const queue = new RequestQueue(maxConcurrent);
  const log = deps.logger || logger;
  const responseCache = deps.responseCache;
  const broadcast = deps.broadcast || require('../utils/websocket').broadcast;
  const db =
    deps.db !== undefined && deps.db !== null
      ? ensureDb(deps.db, 'track-fetch-queue')
      : null;

  /**
   * Add album to track fetch queue
   *
   * @param {string} albumId - Album ID (MusicBrainz or internal)
   * @param {string} artist - Artist name for search
   * @param {string} album - Album name for search
   * @returns {Promise<void>}
   */
  async function add(albumId, artist, album) {
    if (!albumId || !artist || !album) {
      log.debug('Skipping track fetch: missing required fields', {
        albumId,
        hasArtist: !!artist,
        hasAlbum: !!album,
      });
      return;
    }

    log.debug('Queueing track fetch', { albumId, artist, album });
    incQueueItems('track');

    return queue.addBackground(
      async () => {
        try {
          await fetchAndStoreTracks(albumId, artist, album);
          incQueueItemsProcessed('track');
        } catch (error) {
          incQueueItemsFailed('track');
          log.warn('Track fetch failed', {
            albumId,
            artist,
            album,
            error: error.message,
          });
          // Don't throw - track fetch failures shouldn't block the queue
        }
      },
      { logger: log, kind: 'tracks', albumId }
    );
  }

  const { fetchItunesTracks, fetchDeezerTracks } = createTrackLookups(deps, {
    selectItunesId: (results, artist, album) =>
      pickBestOrFirst(
        results,
        artist,
        album,
        (r) => r.artistName,
        (r) => r.collectionName
      )?.collectionId,
    selectDeezerId: (results, artist, album) =>
      pickBestOrFirst(
        results,
        artist,
        album,
        (r) => r.artist?.name,
        (r) => r.title
      )?.id,
    formatResult: (tracks, source) => ({ tracks, source }),
    onItunesError: (err) =>
      log.debug('iTunes track fetch error', { error: err.message }),
    onDeezerError: (err) =>
      log.debug('Deezer track fetch error', { error: err.message }),
  });

  /**
   * Fetch tracks from available sources and store in database
   *
   * @param {string} albumId - Album ID to update
   * @param {string} artist - Artist name
   * @param {string} album - Album name
   * @returns {Promise<void>}
   */
  async function fetchAndStoreTracks(albumId, artist, album) {
    if (!db) {
      throw new Error('track-fetch-queue requires deps.db');
    }

    const missingTracks = await db.raw(
      'SELECT album_id FROM albums WHERE album_id = $1 AND tracks IS NULL',
      [albumId]
    );
    if (missingTracks.rows.length === 0) return;

    const artistClean = sanitizeQuery(artist);
    const albumClean = sanitizeQuery(album);

    log.debug('Fetching tracks', {
      albumId,
      artistClean,
      albumClean,
    });

    const result = await firstTrackList([
      fetchDeezerTracks(artistClean, albumClean),
      fetchItunesTracks(artistClean, albumClean),
    ]);
    if (!result) {
      log.debug('No tracks found from any source', { albumId, artist, album });
      return;
    }

    // Update database
    log.debug('Storing tracks in database', {
      albumId,
      trackCount: result.tracks.length,
      source: result.source,
    });

    const dbResult = await db.raw(
      'UPDATE albums SET tracks = $1, updated_at = NOW() WHERE album_id = $2 AND tracks IS NULL',
      [JSON.stringify(result.tracks), albumId],
      { name: 'track-fetch-update-tracks' }
    );

    if (dbResult.rowCount === 0) {
      // Explicit tracks or another worker may have won the race during the fetch.
      log.debug('Tracks no longer missing when storing fetch', { albumId });
      return;
    }

    if (responseCache || deps.broadcast) {
      await publishAlbumMetadataUpdate({
        db,
        responseCache,
        broadcast,
        logger: log,
        albumId,
        patch: { tracks: result.tracks },
        operation: 'track-fetch-queue',
      });
    }

    log.info('Tracks fetched successfully', {
      albumId,
      artist,
      album,
      trackCount: result.tracks.length,
      source: result.source,
    });
  }

  /**
   * Get current queue length (for monitoring)
   * @returns {number}
   */
  function getLength() {
    return queue.length;
  }

  return {
    add,
    fetchAndStoreTracks,
    // Expose internal functions for testing
    fetchItunesTracks,
    fetchDeezerTracks,
    get length() {
      return getLength();
    },
  };
}

// Create and export singleton instance (will be initialized with db later)
let trackFetchQueue = null;

/**
 * Initialize the singleton track fetch queue
 * @param {import('../db/types').DbFacade} db - Canonical datastore
 */
function initializeTrackFetchQueue(db, options = {}) {
  if (!trackFetchQueue) {
    trackFetchQueue = createTrackFetchQueue({ db, ...options });
    logger.info('Track fetch queue initialized');
  }
  return trackFetchQueue;
}

/**
 * Get the singleton track fetch queue instance
 * @returns {Object} - TrackFetchQueue instance
 */
function getTrackFetchQueue() {
  if (!trackFetchQueue) {
    throw new Error(
      'Track fetch queue not initialized. Call initializeTrackFetchQueue(db) first.'
    );
  }
  return trackFetchQueue;
}

module.exports = {
  createTrackFetchQueue,
  initializeTrackFetchQueue,
  getTrackFetchQueue,
};
