const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createAudioRepository } = require('../../db/repositories/my-audio');
const { publishAlbumMetadataUpdate } = require('../album-metadata-publisher');
const { check, inspect, convert } = require('./media');

const REVIEW_MS = 30 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_ACTIVE = 4;
const { validateReview, preview } = require('./review');

function reserveUpload(jobs, userId, albumId) {
  const previous = jobs.get(userId);
  check(
    !previous || previous.status === 'done',
    'Finish your current upload first',
    409
  );
  check(
    [...jobs.values()].filter((j) => j.status !== 'done').length < MAX_ACTIVE,
    'Audio processing busy. Try again later',
    429
  );
  const job = { userId, albumId, id: randomUUID(), status: 'reading' };
  jobs.set(userId, job);
  return job;
}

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

  function releaseSlot(job) {
    if (jobs.get(job.userId) === job) jobs.delete(job.userId);
  }

  async function discard(job) {
    releaseSlot(job);
    clearTimeout(job.timer);
    if (job.dir)
      await fs.rm(job.dir, { force: true, recursive: true }).catch(warn);
  }

  function expire(job) {
    job.timer = setTimeout(() => discard(job), REVIEW_MS);
    job.timer.unref();
  }

  async function stage(userId, albumId, receive, signal) {
    check(
      typeof albumId === 'string' && albumId.length <= 500,
      'Invalid album'
    );
    const album = await repo.album(albumId);
    check(album, 'Album not found', 404);
    check((await repo.settings()).quota_mb, 'Audio uploads are disabled', 403);
    const job = reserveUpload(jobs, userId, albumId);
    // Release the slot immediately. Cleanup of this job's private directory
    // can finish after the user has already started a retry.
    const release = () => releaseSlot(job);
    signal?.addEventListener('abort', release, { once: true });
    try {
      await fs.mkdir(root, { recursive: true, mode: 0o700 });
      job.dir = await fs.mkdtemp(path.join(root, 'upload-'));
      signal?.throwIfAborted();
      const files = await receive(job.dir);
      signal?.throwIfAborted();
      job.items = await inspect(files, job.dir, signal);
      signal?.throwIfAborted();
      job.album = album.album;
      job.artist = album.artist;
      job.tracks = Array.isArray(album.tracks) ? album.tracks : [];
      job.status = 'review';
      expire(job);
      return preview(job);
    } catch (err) {
      await discard(job);
      if (signal?.aborted) return;
      if (err.audioStatus) throw err;
      warn(err);
      check(
        false,
        'Could not read the upload. Check the files and ZIP format',
        400
      );
    } finally {
      signal?.removeEventListener('abort', release);
    }
  }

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
    expire(job);
    await cleanup();
  }

  function review(userId, id) {
    const job = jobs.get(userId);
    check(
      job?.id === id && job?.status === 'review',
      'Upload expired or unavailable',
      404
    );
    return job;
  }

  async function confirm(userId, id, body) {
    const job = review(userId, id);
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
      expire(job);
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
    stage,
    confirm,
    library: (userId, admin) => library(repo, jobs, userId, admin),
    ownedFile,
    remove,
    configure,
    cancel: (user, id) => discard(review(user, id)),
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
    completed: job.completed,
    total: job.total,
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
