const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { check, inspect } = require('./media');
const { preview } = require('./review');
const { createTransfer, appendChunk, CHUNK_BYTES } = require('./chunks');

const MAX_ACTIVE = 4;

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
  const job = { userId, albumId, id: randomUUID(), status: 'preparing' };
  jobs.set(userId, job);
  return job;
}

function createAudioUploads({ jobs, root, repo, warn, expiryMs }) {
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
    clearTimeout(job.timer);
    job.timer = setTimeout(() => discard(job), expiryMs);
    job.timer.unref();
  }

  function owned(userId, id, ...states) {
    const job = jobs.get(userId);
    check(
      job?.id === id && states.includes(job.status),
      'Upload expired or unavailable',
      404
    );
    return job;
  }

  async function prepare(userId, albumId) {
    check(
      typeof albumId === 'string' && albumId.length <= 500,
      'Invalid album'
    );
    const album = await repo.album(albumId);
    check(album, 'Album not found', 404);
    check((await repo.settings()).quota_mb, 'Audio uploads are disabled', 403);
    const job = reserveUpload(jobs, userId, albumId);
    job.album = album.album;
    job.artist = album.artist;
    job.tracks = Array.isArray(album.tracks) ? album.tracks : [];
    return job;
  }

  // Release the user's slot immediately on disconnect, while any outstanding
  // file operation finishes in this job's private temporary directory.
  async function run(job, signal, work) {
    const release = () => releaseSlot(job);
    signal.addEventListener('abort', release, { once: true });
    try {
      signal.throwIfAborted();
      if (!job.dir) {
        await fs.mkdir(root, { recursive: true, mode: 0o700 });
        job.dir = await fs.mkdtemp(path.join(root, 'upload-'));
      }
      signal.throwIfAborted();
      const result = await work();
      signal.throwIfAborted();
      expire(job);
      return result;
    } catch (err) {
      await discard(job);
      if (signal.aborted) return;
      if (err.audioStatus) throw err;
      warn(err);
      check(
        false,
        'Could not read the upload. Check the files and ZIP format',
        400
      );
    } finally {
      signal.removeEventListener('abort', release);
    }
  }

  async function read(job, files, signal) {
    signal.throwIfAborted();
    job.items = await inspect(files, job.dir, signal);
    job.status = 'review';
    return preview(job);
  }

  async function stage(userId, albumId, receive, signal) {
    const job = await prepare(userId, albumId);
    job.status = 'reading';
    return run(job, signal, async () =>
      read(job, await receive(job.dir), signal)
    );
  }

  async function begin(userId, albumId, entries, signal) {
    const job = await prepare(userId, albumId);
    return run(job, signal, () => {
      job.transfer = createTransfer(entries, job.dir);
      job.status = 'uploading';
      return { id: job.id, chunkSize: CHUNK_BYTES };
    });
  }

  async function append(userId, id, index, receive) {
    const job = owned(userId, id, 'uploading');
    // Claim the slot before buffering a body, so only one chunk per session
    // can be resident at a time. An interrupted read leaves the offset intact.
    check(!job.receiving, 'Another chunk is still arriving', 503);
    job.receiving = true;
    try {
      const data = await receive();
      check(jobs.get(userId) === job, 'Upload expired or unavailable', 404);
      await saveChunk(job, index, data);
    } finally {
      job.receiving = false;
    }
  }

  async function saveChunk(job, index, data) {
    try {
      await appendChunk(job.transfer, index, data);
      if (jobs.get(job.userId) === job) expire(job);
    } catch (err) {
      if (err.audioStatus) throw err;
      // A failed append may have written a prefix. Never retry on top of it.
      await discard(job);
      warn(err);
      check(
        false,
        'Could not store audio. Please start the upload again.',
        507
      );
    }
  }

  function finish(userId, id, signal) {
    const job = owned(userId, id, 'uploading', 'review');
    if (job.status === 'review') return preview(job);
    const { received, total, files } = job.transfer;
    check(!job.receiving && received === total, 'Upload is incomplete', 409);
    clearTimeout(job.timer);
    job.status = 'reading';
    delete job.transfer;
    return run(job, signal, () => read(job, files, signal));
  }

  return {
    stage,
    begin,
    append,
    finish,
    expire,
    review: (user, id) => owned(user, id, 'review'),
    cancel: (user, id) => discard(owned(user, id, 'uploading', 'review')),
  };
}

module.exports = { createAudioUploads };
