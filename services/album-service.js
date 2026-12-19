/**
 * Album Service
 *
 * Business logic for album metadata operations:
 * - Cover image retrieval and lazy fetching
 * - Summary get/update
 * - Country and genre updates (single + batch)
 * - Fuzzy duplicate detection
 * - Distinct pair management
 * - Metadata merging
 *
 * Follows dependency injection pattern for testability.
 */

const defaultLogger = require('../utils/logger');
const { ensureDb } = require('../db/postgres');
const { TransactionAbort } = require('../db/transaction');
// withTransaction is provided via db.withTransaction now.
const { createBatchUpdate } = require('./album-batch-update');
const { findPotentialDuplicates } = require('../utils/fuzzy-match');
const { createDuplicateCandidates } = require('./duplicate-candidates');
const { resolveCountryCode } = require('../utils/musicbrainz');
const { normalizeImageBuffer } = require('../utils/image-processing');
const {
  invalidateResponseCacheForAlbumUsers,
} = require('./album-cache-invalidation');
const {
  publishAlbumMetadataUpdate,
  publishAlbumMetadataBatch,
} = require('./album-metadata-publisher');
const {
  publishAlbumAvailabilityUpdate,
} = require('./album-availability-publisher');
const { coverImageUrl } = require('./list/item-mapper');
const { createAlbumCoverService } = require('./album-cover-service');
const { prepareExplicitCovers } = require('./list/cover-preparation');
const { createAlbumTaxonomyService } = require('./album-taxonomy-service');
const { taxonomySnapshot } = require('../utils/album-taxonomy');

function coverPatch(albumId, result) {
  return {
    cover_image_url: coverImageUrl(albumId, result.coverImageUpdatedAt),
    cover_thumb_url: coverImageUrl(
      albumId,
      result.coverThumbnailUpdatedAt || result.coverImageUpdatedAt,
      { size: 'thumb' }
    ),
    cover_image_format: result.format,
    cover_image_updated_at: result.coverImageUpdatedAt,
    cover_thumbnail_format: result.thumbnailFormat,
    cover_thumbnail_updated_at: result.coverThumbnailUpdatedAt,
  };
}

/**
 * Create album service with injected dependencies
 * @param {Object} [deps]
 * @param {import("../db/types").DbFacade} [deps.db] - Canonical datastore.
 *   Required at runtime: ensureDb() throws when it is absent.
 * @param {Object} [deps.logger] - Logger instance (defaults to utils/logger)
 * @param {Function} [deps.upsertAlbumRecord] - Helper from _helpers.js
 * @param {Function} [deps.triggerAlbumBackgroundFetches] - Queue enrichment after commit
 * @param {Object} [deps.responseCache] - Response cache for list invalidation
 * @param {Object} [deps.coverCache] - Cover cache passed through to the cover service
 * @param {ReturnType<typeof createAlbumTaxonomyService>} [deps.albumTaxonomyService]
 * @param {Object} [deps.sourceObservationService]
 * @param {Object} [deps.broadcast] - WebSocket broadcast helpers
 */
// eslint-disable-next-line max-lines-per-function -- Cohesive service module with related album operations
function createAlbumService(deps = {}) {
  const logger = deps.logger || defaultLogger;
  const { upsertAlbumRecord } = deps;
  const responseCache = deps.responseCache;
  const coverCache = deps.coverCache;
  const db = ensureDb(deps.db, 'album-service');
  const getCandidates = createDuplicateCandidates({ db });
  const albumCoverService = createAlbumCoverService({
    db,
    logger,
    coverCache,
  });
  const albumTaxonomyService =
    deps.albumTaxonomyService || createAlbumTaxonomyService({ db, logger });
  const sourceObservationService = deps.sourceObservationService;
  const broadcast = deps.broadcast || require('../utils/websocket').broadcast;

  function publishPatch(albumId, patch, operation) {
    if (!Object.keys(patch).length || (!responseCache && !deps.broadcast))
      return;
    return publishAlbumMetadataUpdate({
      db,
      responseCache,
      broadcast,
      logger,
      albumId,
      patch,
      operation,
    });
  }

  async function invalidateCachesForAlbumUsers(albumId) {
    return invalidateResponseCacheForAlbumUsers({
      db,
      responseCache,
      logger,
      albumIds: albumId,
      operation: 'album-service',
    });
  }

  async function notifyTaxonomyUpdated(
    albumId,
    taxonomyUpdatedAt,
    committedTaxonomy = null
  ) {
    await publishAlbumMetadataBatch({
      db,
      responseCache,
      broadcast,
      logger,
      operation: 'album-service-taxonomy',
      committedTaxonomy,
      changes: new Map([[albumId, { patch: {}, taxonomyUpdatedAt }]]),
    });
  }

  async function updateSourceObservation(albumId, sourceObservation, userId) {
    if (!sourceObservationService) {
      throw new Error('Album source observation service is not configured');
    }

    const applied = await db.withTransaction(async (client) => {
      const membership = await client.query(
        `SELECT li._id
         FROM list_items li
         JOIN lists l ON l._id = li.list_id
         WHERE li.album_id = $1 AND l.user_id = $2
         LIMIT 1
         FOR SHARE OF li`,
        [albumId, userId]
      );
      if (membership.rows.length === 0) {
        throw new TransactionAbort(404, { error: 'Album not found' });
      }
      return sourceObservationService.apply(client, albumId, sourceObservation);
    });

    if (applied.result.taxonomyUpdatedAt) {
      await notifyTaxonomyUpdated(albumId, applied.result.taxonomyUpdatedAt);
    } else {
      await invalidateCachesForAlbumUsers(albumId);
    }
    if (applied.result.providerHints?.length > 0) {
      await publishAlbumAvailabilityUpdate({
        db,
        broadcast,
        logger,
        albumId,
        operation: 'album-source-observation',
      });
    }
    return applied;
  }

  function validateOptionalTextField(value, errorMessage) {
    if (value !== null && value !== undefined && typeof value !== 'string') {
      throw new TransactionAbort(400, { error: errorMessage });
    }
  }

  function normalizeOptionalText(value) {
    return value ? value.trim() : null;
  }

  function normalizeCountryValue(country) {
    const normalized = normalizeOptionalText(country);
    if (!normalized || normalized.length !== 2) return normalized;
    return resolveCountryCode(normalized) || normalized;
  }

  async function resolveAuditUserId(userId) {
    if (userId === null || userId === undefined) {
      return null;
    }

    if (typeof userId === 'number' && Number.isSafeInteger(userId)) {
      return userId;
    }

    const normalizedUserId = String(userId).trim();
    if (!normalizedUserId) {
      return null;
    }

    if (/^\d+$/.test(normalizedUserId)) {
      const parsed = Number.parseInt(normalizedUserId, 10);
      if (Number.isSafeInteger(parsed)) {
        return parsed;
      }
    }

    const lookupResult = await db.raw(
      'SELECT id FROM users WHERE _id = $1 LIMIT 1',
      [normalizedUserId]
    );

    return lookupResult.rows[0]?.id || null;
  }

  // Trigger a background cover fetch for an album whose cover is missing.
  function triggerLazyCoverFetch(albumId, artist, album) {
    const { getCoverFetchQueue } = require('./cover-fetch-queue');
    try {
      getCoverFetchQueue().add(albumId, artist, album);
      logger.debug('Triggered lazy cover fetch', { albumId, artist, album });
    } catch (error) {
      logger.warn('Cover fetch queue not available for lazy fetch', {
        albumId,
        error: error.message,
      });
    }
  }

  function coverContentType(format) {
    return format ? `image/${format.toLowerCase()}` : 'image/jpeg';
  }

  /**
   * Get album cover metadata WITHOUT reading the image bytes.
   * Lets the route compute an ETag and answer conditional GETs (304) cheaply,
   * skipping the BYTEA read entirely on revalidations. Mirrors getCoverImage's
   * missing-cover handling (lazy background fetch + 404).
   * @param {string} albumId
   * @returns {Promise<Object>} { albumId, contentType, coverImageUpdatedAt, coverLength }
   */
  async function getCoverMeta(albumId, options = {}) {
    const thumbnail = options.size === 'thumb';
    const result = await db.raw(
      `SELECT cover_image_format,
              cover_image_updated_at,
              cover_thumbnail_format,
              cover_thumbnail_updated_at,
              updated_at,
              artist,
              album,
              octet_length(cover_image) AS cover_length,
              octet_length(cover_thumbnail) AS cover_thumbnail_length
       FROM albums WHERE album_id = $1`,
      [albumId]
    );

    if (!result.rows.length) {
      throw new TransactionAbort(404, { error: 'Album not found' });
    }

    const album = result.rows[0];
    const coverLength = album.cover_length || 0;
    const thumbnailLength = album.cover_thumbnail_length || 0;
    const useThumbnail = thumbnail && thumbnailLength > 0;
    const selectedLength = useThumbnail ? thumbnailLength : coverLength;
    const selectedFormat = useThumbnail
      ? album.cover_thumbnail_format
      : album.cover_image_format;
    const selectedUpdatedAt = useThumbnail
      ? album.cover_thumbnail_updated_at
      : album.cover_image_updated_at;

    if (!coverLength && album.artist && album.album) {
      triggerLazyCoverFetch(albumId, album.artist, album.album);
      throw new TransactionAbort(404, {
        error: 'Image not found (fetching in background)',
      });
    }

    if (!coverLength) {
      throw new TransactionAbort(404, { error: 'Image not found' });
    }

    return {
      albumId,
      contentType: coverContentType(selectedFormat),
      coverImageUpdatedAt: selectedUpdatedAt || album.updated_at,
      coverLength: selectedLength,
    };
  }

  /**
   * Get album cover image data.
   * If cover is missing, triggers an async background fetch.
   * @param {string} albumId
   * @returns {Promise<Object>} { imageBuffer, contentType } or throws
   */
  async function getCoverImage(albumId, options = {}) {
    const thumbnail = options.size === 'thumb';
    // Check lengths without fetching either TOAST value into Node.
    const useThumbnail =
      '$2 AND octet_length(cover_thumbnail) > 0 AND octet_length(cover_image) > 0';
    const result = await db.raw(
      `SELECT CASE WHEN ${useThumbnail} THEN cover_thumbnail ELSE cover_image END AS cover_image,
              CASE WHEN ${useThumbnail} THEN cover_thumbnail_format ELSE cover_image_format END AS cover_image_format,
              CASE WHEN ${useThumbnail} THEN cover_thumbnail_updated_at ELSE cover_image_updated_at END AS cover_image_updated_at,
              updated_at,
              artist,
              album
       FROM albums WHERE album_id = $1`,
      [albumId, thumbnail]
    );

    if (!result.rows.length) {
      throw new TransactionAbort(404, { error: 'Album not found' });
    }

    const album = result.rows[0];

    // If cover is missing, trigger async fetch
    if (!album.cover_image?.length && album.artist && album.album) {
      triggerLazyCoverFetch(albumId, album.artist, album.album);
      throw new TransactionAbort(404, {
        error: 'Image not found (fetching in background)',
      });
    }

    if (!album.cover_image?.length) {
      throw new TransactionAbort(404, { error: 'Image not found' });
    }

    const imageBuffer = normalizeImageBuffer(album.cover_image);

    return {
      imageBuffer,
      contentType: coverContentType(album.cover_image_format),
      albumId,
      coverImageUpdatedAt: album.cover_image_updated_at || album.updated_at,
    };
  }

  function getCachedCover(albumId, options = {}) {
    if (!coverCache || typeof coverCache.get !== 'function') return null;
    return coverCache.get({
      albumId,
      size: options.size || 'full',
      version: options.version,
    });
  }

  function cacheCover(albumId, options = {}) {
    if (!coverCache || typeof coverCache.set !== 'function') return false;
    return coverCache.set({
      albumId,
      size: options.size || 'full',
      version: options.version,
      imageBuffer: options.imageBuffer,
      contentType: options.contentType,
      headers: options.headers,
    });
  }

  async function updateCoverImage(albumId, coverImagePayload, userId) {
    const result = await albumCoverService.updateCoverImage(
      albumId,
      coverImagePayload,
      userId
    );
    await publishPatch(
      albumId,
      coverPatch(albumId, result),
      'album-service-cover'
    );
    return result;
  }

  /**
   * Get album summary.
   * @param {string} albumId
   * @returns {Promise<Object>} { summary, summarySource }
   */
  async function getSummary(albumId) {
    const result = await db.raw(
      `SELECT summary, summary_source FROM albums WHERE album_id = $1`,
      [albumId]
    );

    if (result.rows.length === 0) {
      throw new TransactionAbort(404, { error: 'Album not found' });
    }

    return {
      summary: result.rows[0].summary || '',
      summarySource: result.rows[0].summary_source || '',
    };
  }

  /**
   * Update album summary.
   * @param {string} albumId
   * @param {string} summary
   * @param {string} summarySource
   */
  async function updateSummary(albumId, summary, summarySource) {
    const result = await db.raw(
      `UPDATE albums 
       SET summary = COALESCE($1, summary),
           summary_source = COALESCE($2, summary_source),
           updated_at = NOW()
       WHERE album_id = $3
       RETURNING album_id, OLD.summary IS DISTINCT FROM NEW.summary AS changed_summary,
                 OLD.summary_source IS DISTINCT FROM NEW.summary_source AS changed_source`,
      [summary || null, summarySource || null, albumId]
    );

    if (result.rows.length === 0) {
      throw new TransactionAbort(404, { error: 'Album not found' });
    }
    const row = result.rows[0];
    await publishPatch(
      albumId,
      {
        ...(row.changed_summary && { summary }),
        ...(row.changed_source && { summary_source: summarySource }),
      },
      'album-service-summary'
    );
  }

  /**
   * Update album country.
   * @param {string} albumId
   * @param {string|null} country
   * @param {string} userId - For logging
   */
  async function updateCountry(albumId, country, userId) {
    validateOptionalTextField(country, 'Invalid country value');

    const trimmedCountry = normalizeCountryValue(country);

    const result = await db.raw(
      'UPDATE albums SET country = $1, updated_at = $2 WHERE album_id = $3 RETURNING album_id',
      [trimmedCountry, new Date(), albumId]
    );

    if (result.rows.length === 0) {
      throw new TransactionAbort(404, { error: 'Album not found' });
    }

    await publishPatch(
      albumId,
      { country: trimmedCountry },
      'album-service-country'
    );

    logger.info('Album country updated', {
      userId,
      albumId,
      country: trimmedCountry,
    });
  }

  /**
   * Update album genres.
   * @param {string} albumId
   * @param {Object} genres - { genre_1?, genre_2? }
   * @param {string} userId - For logging
   */
  async function updateGenres(albumId, genres, userId) {
    const { genre_1, genre_2 } = genres;

    validateOptionalTextField(genre_1, 'Invalid genre values');
    validateOptionalTextField(genre_2, 'Invalid genre values');

    if (genre_1 === undefined && genre_2 === undefined) {
      throw new TransactionAbort(400, {
        error: 'No genre updates provided',
      });
    }
    const taxonomyResult = await albumTaxonomyService.applyManualGenreOverrides(
      albumId,
      {
        ...(genre_1 !== undefined && { genre_1 }),
        ...(genre_2 !== undefined && { genre_2 }),
      },
      { updatedBy: userId == null ? null : String(userId) }
    );

    await notifyTaxonomyUpdated(
      albumId,
      taxonomyResult?.taxonomy_updated_at || null,
      taxonomyResult
    );

    logger.info('Album genres updated', { userId, albumId, genre_1, genre_2 });
  }

  async function resetGenres(albumId, userId) {
    const taxonomyResult = await albumTaxonomyService.resetManualGenreOverrides(
      albumId,
      {
        updatedBy: userId == null ? null : String(userId),
      }
    );
    await notifyTaxonomyUpdated(
      albumId,
      taxonomyResult?.taxonomy_updated_at || null,
      taxonomyResult
    );
    logger.info('Album genre overrides reset', { userId, albumId });
  }

  async function getTaxonomy(albumId) {
    const result = await db.raw(
      `SELECT album_taxonomy, taxonomy_updated_at, genre_1, genre_2
       FROM albums WHERE album_id = $1`,
      [albumId]
    );
    if (result.rows.length === 0) {
      throw new TransactionAbort(404, { error: 'Album not found' });
    }
    return taxonomySnapshot(result.rows[0]);
  }

  const batchUpdate = createBatchUpdate({
    db,
    logger,
    broadcast,
    responseCache,
    validateOptionalTextField,
    normalizeOptionalText,
    normalizeCountryValue,
  });

  /**
   * Check for similar albums (fuzzy duplicate detection).
   * @param {Object} newAlbum - { artist, album, album_id? }
   * @returns {Promise<Object>} { hasSimilar, shouldAutoMerge, matches }
   */
  async function checkSimilar(newAlbum) {
    const { artist, album, album_id } = newAlbum;

    if (!artist || !album) {
      throw new TransactionAbort(400, {
        error: 'artist and album are required',
      });
    }

    // Keep every candidate: a trigram pre-filter cannot reproduce the fuzzy
    // scorer's artist and title thresholds. Only exclusions are ID-specific.
    const [candidates, excludedPairsResult] = await Promise.all([
      getCandidates(),
      album_id
        ? db.raw(
            `SELECT album_id_1, album_id_2 FROM album_distinct_pairs
             WHERE album_id_1 = $1 OR album_id_2 = $1`,
            [album_id]
          )
        : { rows: [] },
    ]);

    const excludePairs = new Set();
    for (const row of excludedPairsResult.rows) {
      excludePairs.add(`${row.album_id_1}::${row.album_id_2}`);
    }

    const matches = findPotentialDuplicates(
      { artist, album, album_id },
      candidates,
      {
        maxResults: 3,
        excludePairs,
      }
    );

    const bestMatch = matches[0];
    const shouldAutoMerge = bestMatch?.shouldAutoMerge || false;

    return {
      hasSimilar: matches.length > 0,
      shouldAutoMerge,
      matches: matches.map((m) => ({
        album_id: m.candidate.album_id,
        artist: m.candidate.artist,
        album: m.candidate.album,
        hasCover: m.candidate.has_cover,
        confidence: Math.round(m.confidence * 100),
        shouldAutoMerge: m.shouldAutoMerge,
      })),
    };
  }

  /**
   * Mark two albums as distinct (not the same album).
   * @param {string} albumId1
   * @param {string} albumId2
   * @param {string} userId - For logging/audit
   */
  async function markDistinct(albumId1, albumId2, userId) {
    if (!albumId1 || !albumId2) {
      throw new TransactionAbort(400, {
        error: 'album_id_1 and album_id_2 are required',
      });
    }

    if (albumId1 === albumId2) {
      throw new TransactionAbort(400, {
        error: 'Cannot mark album as distinct from itself',
      });
    }

    const [id1, id2] =
      albumId1 < albumId2 ? [albumId1, albumId2] : [albumId2, albumId1];

    const createdBy = await resolveAuditUserId(userId);

    await db.raw(
      `INSERT INTO album_distinct_pairs (album_id_1, album_id_2, created_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (album_id_1, album_id_2) DO NOTHING`,
      [id1, id2, createdBy]
    );

    logger.info('Albums marked as distinct', {
      album_id_1: id1,
      album_id_2: id2,
      userId,
      createdBy,
    });
  }

  /**
   * Merge metadata into an existing canonical album.
   * @param {Object} albumData - { album_id, artist, album, cover_image, cover_image_format, tracks }
   * @param {string} userId - For logging
   * @returns {Promise<string>} The canonical album_id
   */
  async function mergeMetadata(albumData, userId) {
    if (!albumData.album_id) {
      throw new TransactionAbort(400, { error: 'album_id is required' });
    }

    const input = { ...albumData };
    await prepareExplicitCovers([input], TransactionAbort);
    const result = await db.withTransaction((client) =>
      upsertAlbumRecord(input, new Date(), client, true)
    );
    const canonicalId = result.albumId;
    // The publisher resolves the actual current values in one versioned read.
    const patch = Object.fromEntries(
      result.changedFields.map((field) => [field, null])
    );
    if (result.cover) {
      coverCache?.invalidateAlbum?.(canonicalId);
      Object.assign(patch, coverPatch(canonicalId, result.cover));
    }
    await publishPatch(canonicalId, patch, 'album-service-merge');
    deps.triggerAlbumBackgroundFetches?.([
      {
        ...result,
        album_id: canonicalId,
        artist: input.artist,
        album: input.album,
      },
    ]);

    logger.info('Album metadata merged', {
      album_id: canonicalId,
      userId,
    });

    return canonicalId;
  }

  return {
    getCoverMeta,
    getCoverImage,
    getCachedCover,
    cacheCover,
    updateCoverImage,
    getSummary,
    updateSummary,
    updateCountry,
    updateGenres,
    resetGenres,
    getTaxonomy,
    notifyTaxonomyUpdated,
    updateSourceObservation,
    batchUpdate,
    checkSimilar,
    markDistinct,
    mergeMetadata,
  };
}

module.exports = { createAlbumService };
