import { audioRequest } from './player.js';

const STALL_MS = 90_000;
const CLEANUP_MS = 10_000;
const MAX_RETRIES = 3;
const BACKOFF_MS = 500;
const TRANSIENT = new Set([408, 429, 500, 502, 503, 504, 520, 522, 524]);

// Reset the idle timeout on network activity. Each retry gets a fresh signal.
async function timedRequest(url, method, body, signal, progress) {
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
    return await audioRequest(url, method, body, {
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

function pause(ms, signal) {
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

async function sendChunk(url, chunk, signal, tracker, offset) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      await timedRequest(url, 'PUT', chunk, signal, (loaded) =>
        tracker.update(offset + loaded)
      );
      return;
    } catch (err) {
      signal.throwIfAborted();
      const retryable =
        err instanceof TypeError ||
        err.name === 'TimeoutError' ||
        TRANSIENT.has(err.status);
      if (!retryable || attempt === MAX_RETRIES) throw err;
      tracker.retry(attempt + 1, MAX_RETRIES);
      await pause(BACKOFF_MS * 2 ** attempt, signal);
    }
  }
}

export async function transferAudio(albumId, files, signal, tracker) {
  const manifest = files.map(({ name, size }) => ({ name, size }));
  const { id, chunkSize } = await timedRequest(
    '/uploads?albumId=' + encodeURIComponent(albumId),
    'POST',
    { files: manifest },
    signal
  );
  const url = '/uploads/' + encodeURIComponent(id);
  let index = 0;
  let sent = 0;
  try {
    if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0)
      throw new Error('Invalid upload chunk size');
    for (const file of files) {
      for (let start = 0; start < file.size; start += chunkSize) {
        const chunk = file.slice(start, start + chunkSize);
        await sendChunk(url + '/chunks/' + index, chunk, signal, tracker, sent);
        sent += chunk.size;
        index++;
        tracker.update(sent);
      }
    }
  } catch (error) {
    // The upload signal may already be aborted. Idle sessions also expire server-side.
    await audioRequest(url, 'DELETE', undefined, {
      signal: AbortSignal.timeout(CLEANUP_MS),
    }).catch(() => {});
    throw error;
  }
  tracker.reading();
  return timedRequest(url + '/finish', 'POST', undefined, signal);
}
