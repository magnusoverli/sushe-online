// One budget for the whole list, including later progressive batches.
const MAX_CONCURRENT_COVER_LOADS = 12;

export function createCoverQueue() {
  const pending = new Set();
  const active = new Set();

  function drain() {
    for (const image of pending) {
      if (active.size >= MAX_CONCURRENT_COVER_LOADS) break;
      pending.delete(image);
      // The list may have changed while this cover was waiting.
      if (image.isConnected !== false) start(image);
    }
  }

  function start(image) {
    const src = image.dataset.lazySrc;
    if (!src) return;
    active.add(image);
    const release = () => {
      image.removeEventListener?.('load', release);
      image.removeEventListener?.('error', release);
      if (active.delete(image)) drain();
    };
    image.addEventListener?.('load', release);
    image.addEventListener?.('error', release);
    image.dataset.coverSrc = src;
    delete image.dataset.lazySrc;
    image.src = src;
  }

  function enqueue(image) {
    // New batches can still be in a fragment when they are queued.
    if (active.size < MAX_CONCURRENT_COVER_LOADS) start(image);
    else pending.add(image);
  }

  function reset() {
    pending.clear();
    active.clear();
  }

  return { enqueue, reset };
}
