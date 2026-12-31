const express = require('express');
const { pipeline } = require('node:stream/promises');
const { createAudioBackup } = require('../../services/my-audio/backup');
const { MAX_HEADER } = require('../../services/my-audio/archive');
const { CHUNK_BYTES } = require('../../services/my-audio/chunks');

module.exports = (app, deps) => {
  const {
    ensureAuthAPI,
    ensureAdmin,
    logger = require('../../utils/logger'),
  } = deps;
  const service = createAudioBackup({ ...deps, logger });
  const router = express.Router();
  const binaryBody = (limit) =>
    express.raw({ type: 'application/octet-stream', inflate: false, limit });
  router.use(ensureAuthAPI, ensureAdmin, (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store, no-transform');
    next();
  });
  router.get('/integrity', async (_req, res) =>
    res.json(await service.inspect())
  );
  for (const mode of ['download', 'restore']) {
    router.post('/' + mode, binaryBody(MAX_HEADER), async (req, res) => {
      const job = await service.prepare(
        req.user._id,
        mode,
        req.body,
        req.query.size
      );
      if (res.destroyed) await service.cancel(req.user._id, job.id);
      else res.json(job);
    });
  }
  router.get('/:id/download', async (req, res) => {
    await service.download(
      req.user._id,
      req.params.id,
      ({ name, total }, blocks) => {
        res
          .attachment(name)
          .type('application/octet-stream')
          .set('Content-Length', String(total));
        return pipeline(blocks, res);
      }
    );
  });
  router.get('/:id/progress', (req, res) =>
    res.json(service.progress(req.user._id, req.params.id))
  );
  router.put(
    '/:id/blocks/:offset',
    binaryBody(CHUNK_BYTES),
    async (req, res) => {
      res.json(
        await service.append(
          req.user._id,
          req.params.id,
          Number(req.params.offset),
          req.body
        )
      );
    }
  );
  router.delete('/:id', async (req, res) => {
    await service.cancel(req.user._id, req.params.id);
    res.sendStatus(204);
  });
  router.use((err, _req, res, next) => {
    if (res.headersSent || res.destroyed) return next(err);
    if (err.audioStatus)
      return res.status(err.audioStatus).json({ error: err.message });
    if (err.type === 'entity.too.large')
      return res.status(413).json({ error: 'Audio transfer block too large.' });
    logger.error('Admin audio transfer failed', { code: err.code });
    res.status(500).json({
      error:
        err.code === 'ENOSPC'
          ? 'Audio storage is full.'
          : 'Audio transfer failed. Check storage and retry.',
    });
  });
  app.use('/admin/audio-backup', router);
};
