/**
 * Availability Resolution Job
 *
 * Admin-triggered bulk resolution of streaming-platform availability across the
 * album catalog. Mirrors the image-refetch job: in-memory state, a stoppable
 * loop, and a polled progress snapshot. Shares the exact resolution graph the
 * live fetch queue and the backfill CLI use (Odesli + MusicBrainz + target
 * direct sources), so a manual run and the automatic queue stay in sync.
 *
 * Resolution is serialized and Odesli-paced, so a full run is long; progress is
 * exposed for 1.5 s polling and the loop checks the stop flag every album.
 */

const { ensureDb } = require('../db/postgres');
const { createJobProgress } = require('./job-progress');
const logger = require('../utils/logger');
const { wait } = require('../utils/request-queue');
const { ODESLI_RATE_LIMIT_MS } = require('./availability/platforms');
const {
  AVAILABILITY_RESOLUTION_VERSION,
} = require('./availability-resolution-service');
const {
  buildAvailabilityResolution,
} = require('./availability/build-resolution');

function createAvailabilityResolutionJob(deps = {}) {
  const db = /** @type {import('../db/types').DbFacade} */ (
    ensureDb(deps.db, 'availability-resolution-job')
  );
  const log = deps.logger || logger;
  const paceMs =
    deps.rateLimitMs === undefined ? ODESLI_RATE_LIMIT_MS : deps.rateLimitMs;
  const resolution =
    deps.resolution ||
    buildAvailabilityResolution({ db, logger: log, mbFetch: deps.mbFetch })
      .resolution;

  const job = createJobProgress({ resolved: 0, skipped: 0, failed: 0 });
  const { isJobRunning, stopJob, getProgress } = job;
  let lastSummary = null;

  /**
   * Catalog-wide availability coverage.
   * @returns {Promise<{totalAlbums:number, resolved:number, unresolved:number}>}
   */
  async function getStats() {
    const result = await db.raw(
      `
      SELECT
        (SELECT COUNT(*) FROM albums
          WHERE artist IS NOT NULL AND album IS NOT NULL) AS total,
         (SELECT COUNT(*) FROM albums
           WHERE artist IS NOT NULL
             AND album IS NOT NULL
             AND availability_resolution_version >= $1) AS resolved
    `,
      [AVAILABILITY_RESOLUTION_VERSION]
    );
    const row = result.rows[0] || {};
    const totalAlbums = parseInt(row.total, 10) || 0;
    const resolved = parseInt(row.resolved, 10) || 0;
    return {
      totalAlbums,
      resolved,
      unresolved: Math.max(0, totalAlbums - resolved),
    };
  }

  function getLastSummary() {
    return lastSummary ? { ...lastSummary } : null;
  }

  /**
   * Candidate albums to resolve. By default only those not yet
   * availability-resolved; `all` reconsiders every album (non-destructive
   * re-resolution, matching the backfill CLI).
   */
  async function selectCandidates(all) {
    const params = all ? [] : [AVAILABILITY_RESOLUTION_VERSION];
    const { rows } = await db.raw(
      `SELECT a.album_id, a.artist, a.album
         FROM albums a
        WHERE a.artist IS NOT NULL AND a.album IS NOT NULL
          ${all ? '' : 'AND a.availability_resolution_version < $1'}
        ORDER BY a.artist, a.album`,
      params
    );
    return rows;
  }

  /**
   * Resolve availability across the candidate set.
   * @param {{all?:boolean}} [options]
   * @returns {Promise<Object>} summary
   */
  async function resolveAll(options = {}) {
    if (isJobRunning()) {
      throw new Error('Availability resolution job is already running');
    }

    const all = options.all === true;
    lastSummary = null;
    const run = job.start();
    const { summary } = run;

    try {
      log.info('Starting availability resolution job', { all });

      const candidates = await selectCandidates(all);
      summary.total = candidates.length;

      for (let i = 0; i < candidates.length; i++) {
        if (run.shouldStop) {
          summary.stoppedEarly = true;
          break;
        }

        const row = candidates[i];
        try {
          const result = await resolution.resolveAvailability({
            albumId: row.album_id,
            artist: row.artist,
            album: row.album,
          });
          if (result.action === 'resolved') {
            summary.resolved++;
          } else if (result.transient === true) {
            summary.failed++;
          } else {
            summary.skipped++;
          }
        } catch (err) {
          summary.failed++;
          log.warn('Availability resolution failed for album', {
            albumId: row.album_id,
            error: err.message,
          });
        }

        run.processed++;

        // Pace by the Odesli rate limit, but not after the final album.
        if (i < candidates.length - 1) {
          await wait(paceMs);
        }
      }

      job.complete();
      log.info('Availability resolution job completed', summary);
      lastSummary = { ...summary };
      return summary;
    } finally {
      job.reset();
    }
  }

  return {
    getStats,
    isJobRunning,
    stopJob,
    getProgress,
    getLastSummary,
    resolveAll,
  };
}

module.exports = { createAvailabilityResolutionJob };
