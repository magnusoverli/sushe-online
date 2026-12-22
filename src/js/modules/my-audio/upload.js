import { createTransferProgress } from '../transfer-progress.js';
import { transferAudio } from './transfer.js';

const MAX_FILES = 150;
const MAX_BYTES = 2_000_000_000;

export function progressBar(label, value = null, max = 100) {
  return `<progress class="transfer-progress" aria-label="${label}" max="${max}" ${value === null ? '' : `value="${value}"`}></progress>`;
}

export async function uploadAudio(albumId, selection, panel) {
  const files = Array.from(selection);
  const total = files.reduce((n, file) => n + file.size, 0);
  if (!files.length || files.length > MAX_FILES || total > MAX_BYTES)
    throw new Error('Choose up to 150 files and 2 GB.');
  if (files.some((file) => !file.size))
    throw new Error('Remove empty files before uploading.');

  const controller = new AbortController();
  const tracker = trackUpload(panel, controller, total);
  try {
    return await transferAudio(albumId, files, controller.signal, tracker);
  } finally {
    tracker.hide();
  }
}

function trackUpload(panel, controller, total) {
  const bar = panel.querySelector('progress');
  const cancel = panel.querySelector('button');
  const stage = panel.querySelector('[role=status]');
  const progress = createTransferProgress({
    bar,
    text: panel.querySelector('small'),
    percentText: panel.querySelector('strong'),
  });
  let shown = 0;

  function update(loaded) {
    if (shown < loaded) shown = loaded;
    if (stage.textContent !== 'Uploading audio')
      stage.textContent = 'Uploading audio';
    progress.update({ loaded: shown, total });
  }

  function retry(attempt, limit) {
    stage.textContent = `Retrying upload · ${attempt} of ${limit}`;
  }

  function reading() {
    cancel.hidden = true;
    stage.textContent = 'Reading tracks';
    bar.setAttribute('aria-label', stage.textContent);
    progress.waiting('Upload sent. Checking audio files and track details…');
  }

  update(0);
  bar.setAttribute('aria-label', stage.textContent);
  cancel.hidden = false;
  cancel.onclick = () => controller.abort();
  panel.hidden = false;
  function hide() {
    cancel.onclick = null;
    panel.hidden = true;
  }
  return { update, retry, reading, hide };
}
