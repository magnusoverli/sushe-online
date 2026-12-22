const express = require('express');
const multer = require('multer');
const { createAudioLibrary } = require('../../services/my-audio/library');
const {
  check,
  MAX_BYTES,
  MAX_TRACKS,
} = require('../../services/my-audio/media');

function receive(req, res, dir) {
  const upload = multer({
    storage: multer.diskStorage({ destination: dir }),
    limits: { files: MAX_TRACKS, fileSize: MAX_BYTES, fields: 0 },
    defParamCharset: 'utf8',
  }).array('files', MAX_TRACKS);
  return new Promise((resolve, reject) =>
    upload(req, res, (err) => (err ? reject(err) : resolve(req.files)))
  );
}

module.exports = (app, deps) => {
  const { ensureAuthAPI, logger } = deps;
  const audio = createAudioLibrary(deps);
  const router = express.Router();
  const period = 60_000;
  const maintenance = setInterval(
    () =>
      audio
        .maintain()
        .catch((err) =>
          logger.warn('Audio cleanup failed', { code: err.code })
        ),
    period
  ).unref();
  router.use(ensureAuthAPI, (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  router.get('/', async (req, res) =>
    res.json(await audio.library(req.user._id, req.user.role === 'admin'))
  );
  router.put('/settings', async (req, res) => {
    await audio.configure(req.user.role === 'admin', req.body?.quota);
    res.sendStatus(204);
  });
  router.post('/uploads', async (req, res) => {
    check(
      Number(req.get('Content-Length')) <= MAX_BYTES + 1_000_000 &&
        req.is('multipart/form-data'),
      'Select files up to 2 GB',
      413
    );
    if (res.destroyed) return;
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    const preview = await audio.stage(
      req.user._id,
      req.query.albumId,
      (dir) => receive(req, res, dir),
      controller.signal
    );
    if (!res.destroyed) res.json(preview);
  });
  router.post('/uploads/:id', async (req, res) => {
    await audio.confirm(req.user._id, req.params.id, req.body);
    res.sendStatus(202);
  });
  router.delete('/uploads/:id', async (req, res) => {
    await audio.cancel(req.user._id, req.params.id);
    res.sendStatus(204);
  });
  router.get('/tracks/:id', async (req, res) => {
    const file = await audio.ownedFile(req.user._id, req.params.id);
    res.type('audio/mp4').sendFile(file, { cacheControl: false });
  });
  router.delete('/tracks/:id', async (req, res) => {
    await audio.remove(req.user._id, req.params.id);
    res.sendStatus(204);
  });
  router.use((err, req, res, next) => {
    if (!err.audioStatus) return next(err);
    res.status(err.audioStatus).json({ error: err.message });
  });
  app.use('/api/my-audio', router);
  return maintenance;
};
