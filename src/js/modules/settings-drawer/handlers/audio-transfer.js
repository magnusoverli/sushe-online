import { abortableDelay, sendChunk } from '../../chunk-transfer.js';

export const audioBackupUrl = '/admin/audio-backup';
const POLL_MS = 750;
const CLEANUP_MS = 10_000;
const PREFIX = 12;
const MAX_HEADER = 8 * 1024 * 1024;
const BINARY = { 'Content-Type': 'application/octet-stream' };

async function readIndex(file) {
  const prefix = await file.slice(0, PREFIX).arrayBuffer();
  const length =
    prefix.byteLength === PREFIX ? new DataView(prefix).getUint32(8) : 0;
  if (
    length <= PREFIX ||
    length > MAX_HEADER ||
    length > file.size ||
    new globalThis.TextDecoder().decode(prefix.slice(0, 8)) !== 'SUSHEA01'
  )
    throw new Error('Choose a valid .sushe-audio backup.');
  return file.slice(0, length);
}

async function start(apiCall, mode, file, signal) {
  const body = file ? await readIndex(file) : undefined;
  const query = file ? '?size=' + file.size : '';
  return apiCall(audioBackupUrl + '/' + mode + query, {
    method: 'POST',
    body,
    headers: BINARY,
    signal,
  });
}

async function releaseTransfer(apiCall, url) {
  // The transfer signal may already be aborted. Idle jobs also expire server-side.
  try {
    await apiCall(url, {
      method: 'DELETE',
      signal: AbortSignal.timeout(CLEANUP_MS),
    });
  } catch {
    // Keep the original failure if cleanup also fails.
  }
}

function startDownload(doc, job, url) {
  // Let the browser stream straight to disk, even for multi-gigabyte libraries.
  const link = doc.createElement('a');
  link.download = job.name;
  link.href = url + '/download';
  doc.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
  }
}

export async function downloadAudio(
  { apiCall, doc, signal, progress },
  previous
) {
  progress.waiting('Preparing audio backup…');
  const job = await start(apiCall, 'download', previous, signal);
  const url = audioBackupUrl + '/' + job.id;
  let claimed = false;
  try {
    signal.throwIfAborted();
    startDownload(doc, job, url);
    progress.waiting(
      'Starting download… Check your browser for a save prompt.'
    );
    for (;;) {
      await abortableDelay(POLL_MS, signal);
      const status = await apiCall(url + '/progress', { signal });
      claimed = status.sent > 0 || status.finished;
      progress.update({ loaded: status.sent, total: job.total });
      if (!status.finished) continue;
      if (!status.complete)
        throw new Error('Download interrupted. Start a new backup.');
      progress.complete('Backup sent to your browser. Check your downloads.');
      return;
    }
  } finally {
    // Once the browser claims a download, its stream owns the transfer slot.
    if (!claimed) await releaseTransfer(apiCall, url);
  }
}

async function restoreFile({ apiCall, signal, progress }, file) {
  progress.waiting('Checking backup…');
  let job = await start(apiCall, 'restore', file, signal);
  const url = audioBackupUrl + '/' + job.id;
  const request = (path, method, body, options) =>
    apiCall(path, { method, body, headers: BINARY, ...options });
  const tracker = {
    update: (loaded) => progress.update({ loaded, total: job.total }),
    retry: (attempt, max) =>
      progress.waiting('Retrying upload (' + attempt + '/' + max + ')…'),
  };
  try {
    while (job.next) {
      const { offset, length } = job.next;
      job = await sendChunk(
        request,
        url + '/blocks/' + offset,
        file.slice(offset, offset + length),
        signal,
        tracker,
        job.received
      );
      tracker.update(job.received);
    }
    return job.restored;
  } finally {
    await releaseTransfer(apiCall, url);
  }
}

export async function restoreAudio(options, files) {
  const { progress, checkIntegrity } = options;
  let restored = 0;
  for (const [index, file] of files.entries()) {
    options.label.textContent = 'Backup ' + (index + 1) + ' of ' + files.length;
    restored += await restoreFile(options, file);
  }
  progress.waiting('Checking restored recordings…');
  const counts = await checkIntegrity();
  const summary =
    restored + ' recording' + (restored === 1 ? '' : 's') + ' restored. ';
  if (!counts)
    return progress.complete(summary + 'Run the integrity check again.');
  const issues = counts.missing + counts.invalid;
  progress.complete(
    summary +
      (issues
        ? issues + ' still missing or invalid. Check the other backup files.'
        : 'All recordings in the database are present.')
  );
}
