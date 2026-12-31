import { audioRequest } from './player.js';

import { sendChunk, timedRequest } from '../chunk-transfer.js';
const CLEANUP_MS = 10_000;
export async function transferAudio(albumId, files, signal, tracker) {
  const manifest = files.map(({ name, size }) => ({ name, size }));
  const { id, chunkSize } = await timedRequest(
    audioRequest,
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
        await sendChunk(
          audioRequest,
          url + '/chunks/' + index,
          chunk,
          signal,
          tracker,
          sent
        );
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
  return timedRequest(audioRequest, url + '/finish', 'POST', undefined, signal);
}
