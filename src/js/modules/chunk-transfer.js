const STALL_MS = 90_000;

const MAX_RETRIES = 3;
const BACKOFF_MS = 500;
const TRANSIENT = new Set([408, 429, 500, 502, 503, 504, 520, 522, 524]);

// Reset the idle timeout on network activity. Each retry gets a fresh signal.
export async function timedRequest(
  request,
  url,
  method,
  body,
  signal,
  progress
) {
  const controller = new AbortController();
  let timer;
  function reset() {
    clearTimeout(timer);
    timer = setTimeout(
      () =>
        controller.abort(
          new DOMException(
            'Upload stalled. Check your connection and try again.',
            'TimeoutError'
          )
        ),
      STALL_MS
    );
  }
  reset();
  try {
    return await request(url, method, body, {
      signal: AbortSignal.any([signal, controller.signal]),
      onUploadProgress:
        progress &&
        ((event) => {
          reset();
          if (!event.complete) progress(event.loaded);
        }),
    });
  } finally {
    clearTimeout(timer);
  }
}

export function abortableDelay(ms, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

export async function sendChunk(request, url, chunk, signal, tracker, offset) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      return await timedRequest(request, url, 'PUT', chunk, signal, (loaded) =>
        tracker.update(offset + loaded)
      );
    } catch (err) {
      signal.throwIfAborted();
      const retryable =
        err instanceof TypeError ||
        err.name === 'TimeoutError' ||
        TRANSIENT.has(err.status);
      if (!retryable || attempt === MAX_RETRIES) throw err;
      tracker.retry(attempt + 1, MAX_RETRIES);
      await abortableDelay(BACKOFF_MS * 2 ** attempt, signal);
    }
  }
}
