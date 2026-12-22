const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createAudioRepository } = require('../../db/repositories/my-audio');
const { publishAlbumMetadataUpdate } = require('../album-metadata-publisher');
const { check, convert } = require('./media');

const REVIEW_MS = 30 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const { validateReview, preview } = require('./review');
const { createAudioUploads } = require('./uploads');

function createAudioLibrary(deps) {
  const {
    logger,
    db,
    repo = createAudioRepository(db),
    root = process.env.AUDIO_DIR ||
      path.join(process.env.DATA_DIR || 'data', 'audio'),
  } = deps;
  const jobs = new Map();
  const file = (id) => path.resolve(root, id + '.m4a');
  const unlink = (id) => fs.rm(file(id), { force: true });
  const warn = (err) =>
    logger.warn('Audio storage operation failed', { code: err.code });
  const cleanup = () => repo.cleanup(unlink).catch(warn);

  const uploads = createAudioUploads({
    jobs,
    root,
    repo,
    warn,
    expiryMs: REVIEW_MS,
  });

  async function saveTrack(job, track) {
    const id = randomUUID();
    const temp = path.join(job.dir, id + '.m4a');
    const data = await convert(track.source, temp);
    await fs.rename(temp, file(id));
    try {
      const saved = await repo.save(job.userId, job.albumId, {
        ...track,
        ...data,
        id,
      });
      check(saved, 'Storage quota exceeded');
    } catch (err) {
      await unlink(id).catch(warn);
      throw err;
    }
    await fs.rm(track.source, { force: true }).catch(warn);
  }

  async function processJob(job, rows) {
    for (const row of rows) {
      try {
        await saveTrack(job, row);
      } catch (err) {
        warn(err);
        job.errors.push(
          row.name +
            ' — ' +
            (err.audioStatus ? err.message : 'conversion or storage failed')
        );
      }
      job.completed++;
    }
    await fs.rm(job.dir, { recursive: true, force: true }).catch(warn);
    job.status = 'done';
    delete job.items;
    uploads.expire(job);
    await cleanup();
  }

  async function confirm(userId, id, body) {
    const job = uploads.review(userId, id);
    const rows = validateReview(job.items, body?.rows);
    job.status = 'processing';
    job.errors = [];
    job.completed = 0;
    job.total = rows.length;
    clearTimeout(job.timer);
    try {
      if (body.publish === true) {
        check(!job.tracks.length, 'This album already has a tracklist', 409);
        const tracks = rows.map((t) => ({
          name: t.title,
          length: t.duration,
          disc: t.disc,
          number: t.position,
        }));
        check(
          await repo.contribute(job.albumId, tracks),
          'A tracklist was added during review. Continue without sharing',
          409
        );
        await publishAlbumMetadataUpdate({
          ...deps,
          broadcast: deps.app?.locals.broadcast,
          albumId: job.albumId,
          patch: { tracks },
          operation: 'audio-upload',
        });
      }
    } catch (err) {
      job.status = 'review';
      uploads.expire(job);
      throw err;
    }
    void processJob(job, rows).catch(warn);
  }

  async function ownedFile(userId, id) {
    check(
      UUID.test(id) && (await repo.owns(userId, id)),
      'Recording not found',
      404
    );
    return file(id);
  }

  async function remove(userId, id) {
    check(
      UUID.test(id) && (await repo.remove(userId, id)),
      'Recording not found',
      404
    );
    await cleanup();
  }

  async function configure(admin, quota) {
    check(admin, 'Admin access required', 403);
    check(
      Number.isInteger(quota) && quota >= 0 && quota <= 1000000,
      'Invalid quota'
    );
    await repo.setQuota(quota);
  }

  // Recover temporary files left by a process exit. Live reviews expire sooner.
  async function maintain() {
    await cleanup();
    const names = await fs.readdir(root).catch((err) => {
      if (err.code !== 'ENOENT') warn(err);
      return [];
    });
    for (const name of names.filter((n) => /^upload-\w{6}$/.test(n))) {
      const dir = path.join(root, name);
      if ([...jobs.values()].some((j) => j.dir === dir)) continue;
      const stat = await fs.stat(dir);
      if (Date.now() - stat.mtimeMs > REVIEW_MS)
        await fs.rm(dir, { recursive: true, force: true });
    }
  }

  return {
    uploads,
    confirm,
    library: (userId, admin) => library(repo, jobs, userId, admin),
    ownedFile,
    remove,
    configure,
    maintain,
  };
}

async function library(repo, jobs, userId, admin) {
  const [tracks, settings] = await Promise.all([
    repo.library(userId),
    repo.settings(),
  ]);
  const job = jobs.get(userId);
  const status = job && {
    id: job.id,
    status: job.status,
    completed: job.transfer?.received ?? job.completed,
    total: job.transfer?.total ?? job.total,
    errors: job.errors,
    review: job.status === 'review' ? preview(job) : undefined,
  };
  return {
    tracks,
    quota: settings.quota_mb,
    job: status,
    stats: admin ? await repo.stats() : undefined,
  };
}

module.exports = { createAudioLibrary };
