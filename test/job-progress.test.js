const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createImageRefetchService } = require('../services/image-refetch');
const {
  createAvailabilityResolutionJob,
} = require('../services/availability-resolution-job');
const { createMockPool, createMockLogger } = require('./helpers');

const startedAt = '2026-06-01T00:00:00.000Z';
const albums = ['a', 'b', 'c'].map((album_id) => ({ album_id }));

test('simultaneous jobs expose isolated progress, timers and stop requests', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(startedAt) });
  const page = Promise.withResolvers();
  const counting = Promise.withResolvers();
  const images = createImageRefetchService({
    logger: createMockLogger(),
    db: createMockPool([
      { rows: [{ total: 5 }] },
      { rows: [{ total: 2 }] },
      page.promise,
    ]),
    fetchCoverArt: assert.fail,
  });
  const availability = createAvailabilityResolutionJob({
    logger: createMockLogger(),
    db: createMockPool([counting.promise]),
    resolution: { resolveAvailability: async () => ({ action: 'resolved' }) },
    rateLimitMs: 0,
  });

  const refetch = images.refetchAllImages();
  t.mock.timers.tick(1000);
  const resolution = availability.resolveAll();
  await assert.rejects(
    images.refetchAllImages(),
    /Image refetch job is already running/
  );
  await assert.rejects(
    availability.resolveAll(),
    /Availability resolution job is already running/
  );

  const snapshot = images.getProgress();
  assert.deepEqual(snapshot, {
    total: 5,
    processed: 3,
    success: 0,
    failed: 0,
    skipped: 3,
    percentComplete: 60,
    startedAt,
  });
  snapshot.processed = 99;
  assert.equal(images.getProgress().processed, 3);
  assert.deepEqual(availability.getProgress(), {
    total: 0,
    processed: 0,
    resolved: 0,
    skipped: 0,
    failed: 0,
    percentComplete: 0,
    startedAt: '2026-06-01T00:00:01.000Z',
  });

  assert.equal(images.stopJob(), true);
  assert.equal(images.stopJob(), true);
  t.mock.timers.tick(500);
  page.resolve({ rows: albums.slice(0, 2) });
  const stopped = await refetch;
  assert.equal(stopped.stoppedEarly, true);
  assert.equal(stopped.skipped, 3);
  assert.equal(stopped.durationSeconds, 2);
  assert.equal(images.getProgress(), null);
  assert.equal(images.stopJob(), false);
  assert.equal(availability.isJobRunning(), true);

  counting.resolve({ rows: albums.slice(0, 1) });
  const done = await resolution;
  assert.equal(done.resolved, 1);
  assert.equal(done.durationSeconds, 1);
  assert.equal(done.stoppedEarly, false);
  assert.deepEqual(availability.getLastSummary(), done);
  assert.equal(availability.stopJob(), false);
});

test('availability tracks partial results and clears stale summaries on failure or restart', async () => {
  const failure = Promise.withResolvers();
  const snapshots = [];
  const job = createAvailabilityResolutionJob({
    logger: createMockLogger(),
    db: createMockPool([{ rows: albums }, failure.promise, { rows: [] }]),
    resolution: {
      async resolveAvailability({ albumId }) {
        snapshots.push(job.getProgress());
        if (albumId === 'a') return { transient: true };
        job.stopJob();
        return { action: 'skip' };
      },
    },
    rateLimitMs: 0,
  });
  const stopped = await job.resolveAll();
  assert.equal(stopped.stoppedEarly, true);
  assert.equal(stopped.failed, 1);
  assert.equal(stopped.skipped, 1);
  assert.equal(snapshots[0].processed, 0);
  assert.deepEqual(snapshots[1], {
    total: 3,
    processed: 1,
    resolved: 0,
    skipped: 0,
    failed: 1,
    percentComplete: 33,
    startedAt: stopped.startedAt,
  });
  assert.deepEqual(job.getLastSummary(), stopped);
  stopped.failed = 99;
  assert.equal(job.getLastSummary().failed, 1);

  const retry = job.resolveAll();
  assert.equal(job.getLastSummary(), null);
  failure.reject(new Error('candidate query failed'));
  await assert.rejects(retry, /candidate query failed/);
  assert.equal(job.getLastSummary(), null);
  assert.equal(job.getProgress(), null);
  assert.equal(job.stopJob(), false);

  const empty = await job.resolveAll();
  assert.equal(empty.total, 0);
  assert.equal(empty.stoppedEarly, false);
  assert.deepEqual(job.getLastSummary(), empty);
});
