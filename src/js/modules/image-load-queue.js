// A request waiting for an image slot can be cancelled without starting work.
// Each loader keeps its own limit, cache lookup and provider failure policy.
export function createImageQueue(concurrency) {
  const queue = [];
  let running = 0;
  const drain = () => {
    while (running < concurrency && queue.length) queue.shift()();
  };
  const release = () => {
    running--;
    drain();
  };

  return function enqueue(signal, start, recheckCache) {
    return new Promise((resolve, reject) => {
      const cancel = () => {
        const index = queue.indexOf(run);
        if (index >= 0) queue.splice(index, 1);
        resolve(null);
      };
      const run = () => {
        signal?.removeEventListener('abort', cancel);
        if (signal?.aborted) return resolve(null);
        const warmed = recheckCache?.();
        if (warmed) return resolve(warmed.url);
        running++;
        start(resolve, reject).finally(release);
      };
      signal?.addEventListener('abort', cancel, { once: true });
      queue.push(run);
      drain();
    });
  };
}
