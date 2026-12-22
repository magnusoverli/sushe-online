const express = require('express');
const multer = require('multer');
const { CHUNK_BYTES } = require('../../services/my-audio/chunks');
const { createAudioLibrary } = require('../../services/my-audio/library');
const {
  check,
  MAX_BYTES,
  MAX_TRACKS,
} = require('../../services/my-audio/media');

function receive(req, res, dir) {
  check(
    Number(req.get('Content-Length')) <= MAX_BYTES + 1_000_000 &&
      req.is('multipart/form-data'),
    'Select files up to 2 GB',
    413
  );

  const upload = multer({
    storage: multer.diskStorage({ destination: dir }),
    limits: { files: MAX_TRACKS, fileSize: MAX_BYTES, fields: 0 },
    defParamCharset: 'utf8',
  }).array('files', MAX_TRACKS);
  return new Promise((resolve, reject) =>
    upload(req, res, (err) => (err ? reject(err) : resolve(req.files)))
  );
}

const readChunk = express.raw({
  type: 'application/octet-stream',
  limit: CHUNK_BYTES,
  inflate: false,
});

function receiveChunk(req, res) {
  return new Promise((resolve, reject) =>
    readChunk(req, res, (err) => (err ? reject(err) : resolve(req.body)))
  );
}

function disconnectSignal(res) {
  const controller = new AbortController();
  if (res.destroyed) controller.abort();
  else res.once('close', () => controller.abort());
  return controller.signal;
}

function registerUploads(router, uploads) {
  router.post('/uploads', async (req, res) => {
    const { albumId } = req.query;
    const signal = disconnectSignal(res);
    const upload = req.is('application/json')
      ? await uploads.begin(req.user._id, albumId, req.body?.files, signal)
      : await uploads.stage(
          req.user._id,
          albumId,
          (dir) => receive(req, res, dir),
          signal
        );
    if (!res.destroyed) res.json(upload);
  });
  router.put('/uploads/:id/chunks/:index', async (req, res) => {
    const { id, index } = req.params;
    check(
      /^\d+$/.test(index) && req.is('application/octet-stream'),
      'Invalid audio chunk'
    );
    await uploads.append(req.user._id, id, Number(index), () =>
      receiveChunk(req, res)
    );
    res.sendStatus(204);
  });
  router.post('/uploads/:id/finish', async (req, res) => {
    const preview = await uploads.finish(
      req.user._id,
      req.params.id,
      disconnectSignal(res)
    );
    if (!res.destroyed) res.json(preview);
  });
  router.delete('/uploads/:id', async (req, res) => {
    await uploads.cancel(req.user._id, req.params.id);
    res.sendStatus(204);
  });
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
  registerUploads(router, audio.uploads);
  router.post('/uploads/:id', async (req, res) => {
    await audio.confirm(req.user._id, req.params.id, req.body);
    res.sendStatus(202);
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
    if (err.type === 'request.aborted' && res.destroyed) return;
    if (err.type === 'entity.too.large')
      return res.status(413).json({ error: 'Upload chunk too large' });
    if (!err.audioStatus) return next(err);
    res.status(err.audioStatus).json({ error: err.message });
  });
  app.use('/api/my-audio', router);
  return maintenance;
};
