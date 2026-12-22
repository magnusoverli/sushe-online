/**
 * Each service owns one active run. The counters live on its summary, while
 * polling clients receive a snapshot with only the public progress fields.
 */
function createJobProgress(initialCounters) {
  const counterNames = Object.keys(initialCounters);
  let current = null;

  function start() {
    const summary = {
      total: 0,
      ...initialCounters,
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationSeconds: 0,
      stoppedEarly: false,
    };
    current = { summary, processed: 0, shouldStop: false };
    return current;
  }

  function isJobRunning() {
    return current !== null;
  }

  function stopJob() {
    if (!current) return false;
    current.shouldStop = true;
    return true;
  }

  function getProgress() {
    if (!current) return null;
    const { summary, processed } = current;
    const { total, startedAt } = summary;
    const snapshot = { total, processed };
    for (const name of counterNames) snapshot[name] = summary[name];
    snapshot.percentComplete =
      total > 0 ? Math.round((processed / total) * 100) : 0;
    snapshot.startedAt = startedAt;
    return snapshot;
  }

  function complete() {
    const { summary } = current;
    summary.completedAt = new Date().toISOString();
    summary.durationSeconds = Math.round(
      (new Date(summary.completedAt).getTime() -
        new Date(summary.startedAt).getTime()) /
        1000
    );
  }

  function reset() {
    current = null;
  }

  return { start, complete, reset, isJobRunning, stopJob, getProgress };
}

module.exports = { createJobProgress };
