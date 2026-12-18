/**
 * Albums API Routes
 *
 * Thin route handlers that delegate to album-service.js for business logic.
 * Handles: request parsing, response formatting, HTTP-specific concerns.
 */

function coverHeaders(cover, cacheControl) {
  const { albumId, coverImageUpdatedAt, contentType } = cover;
  const length = cover.imageBuffer?.length ?? cover.coverLength;
  const date = coverImageUpdatedAt && new Date(coverImageUpdatedAt);
  const version = date ? date.getTime() : length;
  return {
    version,
    headers: {
      'Cache-Control': cacheControl,
      'Content-Type': contentType,
      'Content-Length': length,
      ETag: `"${albumId}-${version}-${length}"`,
      ...(date && { 'Last-Modified': date.toUTCString() }),
    },
  };
}

async function sendCover(service, req, res) {
  const id = req.params.album_id;
  const size = req.query.size === 'thumb' ? 'thumb' : 'full';
  const version = typeof req.query.v === 'string' ? req.query.v : null;
  const control =
    version !== null
      ? 'private, max-age=31536000, immutable'
      : 'private, max-age=300, must-revalidate';
  const hit = service.getCachedCover(id, { size, version });
  if (hit) {
    res.set({
      ...hit.headers,
      'Cache-Control': control,
      'X-Cover-Cache': 'HIT',
    });
    return req.fresh ? res.status(304).end() : res.send(hit.imageBuffer);
  }

  if (
    req.method === 'HEAD' ||
    req.get('If-None-Match') ||
    req.get('If-Modified-Since')
  ) {
    const meta = await service.getCoverMeta(id, { size });
    const current = coverHeaders(meta, control);
    const cached = service.getCachedCover(meta.albumId, {
      size,
      version: current.version,
    });
    res.set({ ...current.headers, 'X-Cover-Cache': cached ? 'HIT' : 'MISS' });
    if (req.fresh) return res.status(304).end();
    if (req.method === 'HEAD') return res.end();
    if (cached) return res.send(cached.imageBuffer);
    // The cover may change between validation and loading the bytes.
    for (const key of Object.keys(current.headers)) res.removeHeader(key);
  }
  const cover = await service.getCoverImage(id, { size });
  const current = coverHeaders(cover, control);
  res.set({ ...current.headers, 'X-Cover-Cache': 'MISS' });
  service.cacheCover(cover.albumId, {
    size,
    ...current,
    imageBuffer: cover.imageBuffer,
    contentType: cover.contentType,
  });
  return res.send(cover.imageBuffer);
}

module.exports = (app, deps) => {
  const { ensureAuthAPI, logger, albumService } = deps;

  const { createAsyncHandler } = require('../../middleware/async-handler');
  const asyncHandler = createAsyncHandler(logger);

  // Get album cover image
  app.get(
    '/api/albums/:album_id/cover',
    ensureAuthAPI,
    asyncHandler(
      (req, res) => sendCover(albumService, req, res),
      'fetching album cover',
      { errorMessage: 'Error fetching image' }
    )
  );

  // Replace canonical album cover image
  app.patch(
    '/api/albums/:albumId/cover',
    ensureAuthAPI,
    asyncHandler(
      async (req, res) => {
        const result = await albumService.updateCoverImage(
          req.params.albumId,
          req.body.cover_image,
          req.user?._id
        );

        res.json({
          success: true,
          album_id: result.albumId,
          cover_image_format: result.format,
          cover_thumbnail_format: result.thumbnailFormat,
          cover_image_updated_at: result.coverImageUpdatedAt,
          cover_thumbnail_updated_at: result.coverThumbnailUpdatedAt,
          cover_image_url: `/api/albums/${encodeURIComponent(
            result.albumId
          )}/cover?v=${new Date(result.coverImageUpdatedAt).getTime()}`,
          cover_thumb_url: `/api/albums/${encodeURIComponent(
            result.albumId
          )}/cover?size=thumb&v=${new Date(
            result.coverThumbnailUpdatedAt || result.coverImageUpdatedAt
          ).getTime()}`,
        });
      },
      'updating album cover',
      { errorMessage: 'Error updating cover image' }
    )
  );

  // Apply a delayed source observation without changing list membership
  app.put(
    '/api/albums/:albumId/source-observation',
    ensureAuthAPI,
    asyncHandler(async (req, res) => {
      const applied = await albumService.updateSourceObservation(
        req.params.albumId,
        req.body.sourceObservation,
        req.user._id
      );
      res.json({
        success: applied.result.status === 'applied',
        result: applied.result,
        warnings: applied.warnings,
      });
    }, 'updating album source observation')
  );

  // Get single album summary
  app.get(
    '/api/albums/:albumId/summary',
    ensureAuthAPI,
    asyncHandler(
      async (req, res) => {
        const summary = await albumService.getSummary(req.params.albumId);
        res.json(summary);
      },
      'fetching album summary',
      { errorMessage: 'Error fetching summary' }
    )
  );

  // Update album summary (for import)
  app.put(
    '/api/albums/:albumId/summary',
    ensureAuthAPI,
    asyncHandler(
      async (req, res) => {
        await albumService.updateSummary(
          req.params.albumId,
          req.body.summary,
          req.body.summary_source
        );
        res.json({ success: true });
      },
      'updating album summary',
      { errorMessage: 'Error updating summary' }
    )
  );

  // Update canonical album country
  app.patch(
    '/api/albums/:albumId/country',
    ensureAuthAPI,
    asyncHandler(
      async (req, res) => {
        await albumService.updateCountry(
          req.params.albumId,
          req.body.country,
          req.user._id
        );
        res.json({ success: true });
      },
      'updating album country',
      { errorMessage: 'Error updating country' }
    )
  );

  // Update canonical album genres
  app.patch(
    '/api/albums/:albumId/genres',
    ensureAuthAPI,
    asyncHandler(
      async (req, res) => {
        if (req.body.reset === true) {
          await albumService.resetGenres(req.params.albumId, req.user._id);
        } else {
          await albumService.updateGenres(
            req.params.albumId,
            { genre_1: req.body.genre_1, genre_2: req.body.genre_2 },
            req.user._id
          );
        }
        res.json({ success: true });
      },
      'updating album genres',
      { errorMessage: 'Error updating genres' }
    )
  );

  app.get(
    '/api/albums/:albumId/taxonomy',
    ensureAuthAPI,
    asyncHandler(async (req, res) => {
      res.json(await albumService.getTaxonomy(req.params.albumId));
    }, 'fetching album taxonomy')
  );

  // Batch update album metadata
  app.patch(
    '/api/albums/batch-update',
    ensureAuthAPI,
    asyncHandler(async (req, res) => {
      const result = await albumService.batchUpdate(
        req.body.updates,
        req.user._id,
        { includeIds: true }
      );
      res.json({ success: true, ...result });
    }, 'batch updating albums')
  );

  // Check for similar albums (fuzzy duplicate detection)
  app.post(
    '/api/albums/check-similar',
    ensureAuthAPI,
    asyncHandler(
      async (req, res) => {
        const result = await albumService.checkSimilar({
          artist: req.body.artist,
          album: req.body.album,
          album_id: req.body.album_id,
        });
        res.json(result);
      },
      'checking similar albums',
      { errorMessage: 'Error checking for similar albums' }
    )
  );

  // Mark two albums as distinct
  app.post(
    '/api/albums/mark-distinct',
    ensureAuthAPI,
    asyncHandler(async (req, res) => {
      await albumService.markDistinct(
        req.body.album_id_1,
        req.body.album_id_2,
        req.user?._id
      );
      res.json({ success: true });
    }, 'marking albums as distinct')
  );

  // Merge metadata into an existing canonical album
  app.post(
    '/api/albums/merge-metadata',
    ensureAuthAPI,
    asyncHandler(async (req, res) => {
      const canonicalId = await albumService.mergeMetadata(
        {
          album_id: req.body.album_id,
          artist: req.body.artist,
          album: req.body.album,
          cover_image: req.body.cover_image,
          cover_image_format: req.body.cover_image_format,
          tracks: req.body.tracks,
        },
        req.user?._id
      );
      res.json({ success: true, album_id: canonicalId });
    }, 'merging album metadata')
  );
};
