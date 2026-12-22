import { createTransferProgress } from '../transfer-progress.js';
import { audioRequest } from './player.js';

const STALL_MS = 90_000;
const MAX_FILES = 150;
const MAX_BYTES = 2_000_000_000;

export function progressBar(label, value = null, max = 100) {
  return `<progress class="transfer-progress" aria-label="${label}" max="${max}" ${value === null ? '' : `value="${value}"`}></progress>`;
}

export async function uploadAudio(albumId, files, panel) {
  if (
    files.length > MAX_FILES ||
    Array.from(files).reduce((n, file) => n + file.size, 0) > MAX_BYTES
  )
    throw new Error('Choose up to 150 files and 2 GB.');

  const form = new FormData();
  for (const file of files) form.append('files', file);
  const controller = new AbortController();
  const tracker = trackUpload(panel, controller);
  try {
    return await audioRequest(
      '/uploads?albumId=' + encodeURIComponent(albumId),
      'POST',
      form,
      { signal: controller.signal, onUploadProgress: tracker.update }
    );
  } finally {
    tracker.hide();
  }
}

function trackUpload(panel, controller) {
  const bar = panel.querySelector('progress');
  const cancel = panel.querySelector('button');
  const text = panel.querySelector('small');
  const stage = panel.querySelector('[role=status]');
  const progress = createTransferProgress({
    bar,
    text,
    percentText: panel.querySelector('strong'),
  });
  let timeout;

  function update(event) {
    clearTimeout(timeout);
    const message = event.complete
      ? 'No response from the server. Check My Audio before retrying.'
      : 'Upload stalled. Check your connection and try again.';
    timeout = setTimeout(() => controller.abort(new Error(message)), STALL_MS);
    if (event.complete) {
      cancel.hidden = true;
      stage.textContent = 'Reading tracks';
      bar.setAttribute('aria-label', stage.textContent);
      progress.waiting('Upload sent. Checking audio files and track details…');
    } else {
      progress.update(event);
    }
  }

  stage.textContent = 'Uploading audio';
  bar.setAttribute('aria-label', stage.textContent);
  cancel.hidden = false;
  cancel.onclick = () => controller.abort();
  panel.hidden = false;
  function hide() {
    clearTimeout(timeout);
    cancel.onclick = null;
    panel.hidden = true;
  }
  return { update, hide };
}
