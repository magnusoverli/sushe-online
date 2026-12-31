const { randomUUID } = require('node:crypto');
const { createAudioRepository } = require('../../db/repositories/my-audio');
const { audioRoot, inspectStorage } = require('./storage');
const { check } = require('./media');
const { readHeader, planDownload, downloadBlocks } = require('./archive');
const { createAudioRestore } = require('./restore');

const IDLE_MS = 10 * 60_000;

function createAudioBackup({
  db,
  logger,
  repo = createAudioRepository(db),
  root = audioRoot(),
  idleMs = IDLE_MS,
}) {
  let active;
  let lastDownload;
  let scan;

  function inspect() {
    // Coalesce simultaneous admin reads. Return aggregate counts only.
    if (!scan)
      scan = repo
        .inventory()
        .then(async (tracks) => (await inspectStorage(root, tracks)).counts)
        .finally(() => {
          scan = undefined;
        });
    return scan;
  }

  async function release(job) {
    clearTimeout(job.timer);
    if (active === job) active = undefined;
    try {
      await job.restore?.discard();
    } catch (err) {
      logger.warn('Audio restore cleanup failed', { code: err.code });
    }
  }

  function expire(job) {
    job.timer = setTimeout(() => void release(job), idleMs);
    job.timer.unref();
  }

  async function prepare(actor, mode, body, size) {
    check(!active, 'An audio transfer is in progress. Try again later.', 409);
    const job = { actor, id: randomUUID(), mode, busy: true, sent: 0 };
    active = job;
    try {
      const key = await repo.backupKey();
      const header =
        mode === 'restore' || size !== undefined
          ? readHeader(key, body, Number(size))
          : null;
      const tracks = await repo.inventory();
      const storage = await inspectStorage(root, tracks);
      const result =
        mode === 'restore'
          ? prepareRestore(job, { root, repo, key, tracks, storage, header })
          : prepareDownload(job, key, tracks, storage, header);
      logger.info('Admin audio transfer prepared', {
        actor,
        mode,
        total: result.total,
      });
      job.busy = false;
      expire(job);
      return { id: job.id, ...result };
    } catch (error) {
      await release(job);
      throw error;
    }
  }

  function prepareRestore(job, options) {
    job.restore = createAudioRestore(options);
    return job.restore.status();
  }

  function prepareDownload(job, key, tracks, storage, header) {
    const plan = planDownload(key, tracks, header);
    check(
      !plan.selected.some(
        (t) => storage.missing.has(t.id) || storage.invalid.has(t.id)
      ),
      'Missing or damaged recordings. Check audio integrity before backing up.',
      409
    );
    job.blocks = downloadBlocks(root, key, plan);
    const kind = header ? 'incremental' : 'full';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    job.info = {
      total: plan.total,
      count: plan.selected.length,
      name: 'sushe-audio-' + kind + '-' + stamp + '.sushe-audio',
    };
    return job.info;
  }

  function lookup(actor, id, mode) {
    const job = active;
    check(
      job &&
        job.actor === actor &&
        job.id === id &&
        (!mode || mode === job.mode),
      'Audio transfer expired. Start the transfer again.',
      404
    );
    return job;
  }

  function claim(job) {
    check(!job.busy, 'Transfer is busy.', 409);
    clearTimeout(job.timer);
    job.busy = true;
  }

  async function append(actor, id, offset, data) {
    const job = lookup(actor, id, 'restore');
    // A proxy can time out while the first attempt is still syncing to disk.
    // As with completed retries, the job and offset identify the block.
    if (job.pending && job.pending.offset === offset && !job.cancelled)
      return job.pending.write;
    claim(job);
    try {
      job.pending = { offset, write: job.restore.append(offset, data) };
      const result = await job.pending.write;
      job.busy = false;
      if (job.cancelled) await release(job);
      else expire(job);
      if (!result.next)
        logger.info('Admin audio restore completed', {
          actor,
          restored: result.restored,
        });
      return result;
    } catch (err) {
      await release(job);
      throw err;
    } finally {
      job.pending = undefined;
    }
  }

  async function download(actor, id, send) {
    const job = lookup(actor, id, 'download');
    claim(job);
    let complete = false;
    async function* blocks() {
      for await (const block of job.blocks) {
        yield block;
        job.sent += block.length;
      }
    }
    try {
      await send(job.info, blocks());
      complete = true;
      logger.info('Admin audio backup sent', { actor, bytes: job.sent });
    } finally {
      lastDownload = { actor, id, sent: job.sent, complete, finished: true };
      await release(job);
    }
  }

  function progress(actor, id) {
    if (lastDownload?.actor === actor && lastDownload.id === id) {
      const { sent, complete, finished } = lastDownload;
      return { sent, complete, finished };
    }
    return { sent: lookup(actor, id, 'download').sent, finished: false };
  }

  async function cancel(actor, id) {
    if (!active) return;
    const job = lookup(actor, id, undefined);
    if (job.busy && job.restore) {
      job.cancelled = true;
      return;
    }
    check(!job.busy, 'Transfer is busy.', 409);
    await release(job);
  }

  return { inspect, prepare, append, download, progress, cancel };
}
module.exports = { createAudioBackup };
