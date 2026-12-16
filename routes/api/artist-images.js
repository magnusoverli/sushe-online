/**
 * Artist picture lookup for the add-album artist list.
 * Resolution and caching live in services/artist-image-service.js.
 */

const { createAsyncHandler } = require('../../middleware/async-handler');

/**
 * @param {Object} app - Express app instance
 * @param {Object} deps - Dependencies
 */
module.exports = (app, deps) => {
  const { ensureAuthAPI, logger, artistImageService } = deps;
  const asyncHandler = createAsyncHandler(logger);

  app.get(
    '/api/artist-image',
    ensureAuthAPI,
    asyncHandler(async (req, res) => {
      const controller = new AbortController();
      const abort = () => controller.abort();
      res.once('close', abort);
      try {
        const image = await artistImageService.resolve({
          mbid: req.query.mbid,
          name: req.query.name,
          fallback: req.query.fallback,
          signal: controller.signal,
        });
        if (image.temporary) {
          res.set('Cache-Control', 'no-store');
          return res
            .status(503)
            .json({ error: 'Artist image temporarily unavailable' });
        }
        res.set('Cache-Control', 'private, max-age=3600');
        res.json(image);
      } catch (error) {
        if (controller.signal.aborted || res.destroyed) return;
        if (error.status !== 400) throw error;
        res.status(400).json({ error: error.message });
      } finally {
        res.removeListener('close', abort);
      }
    }, 'fetching artist image')
  );
};
