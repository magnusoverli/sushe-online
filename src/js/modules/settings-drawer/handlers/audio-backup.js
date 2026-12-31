import { bindFilePicker, renderFilePicker } from '../file-picker.js';
import { createTransferProgress } from '../../transfer-progress.js';
import { metrics } from '../renderers/admin-metrics.js';
import {
  audioBackupUrl,
  downloadAudio,
  restoreAudio,
} from './audio-transfer.js';

function dialogContent(restore) {
  return `
  <div data-options class="settings-form-group">
    ${
      restore
        ? '<p class="settings-description">Choose a full backup and any increments, or add more files later. Only missing recordings listed in this database will be restored.</p>'
        : `<label class="settings-label" for="audioBackupKind">Backup type</label>
      <select class="settings-input" id="audioBackupKind">
        <option value="full">Full · All recordings</option>
        <option value="incremental">Incremental · New recordings</option>
      </select>
      <p class="settings-description mt-2">Audio is encrypted. Download a database backup after upgrading to keep the recovery key. The two backups can be taken at different times.</p>`
    }
    <div class="mt-4 ${restore ? '' : 'hidden'}" data-source>
      ${renderFilePicker({
        id: 'audioBackupFiles',
        label: restore ? 'Audio backups' : 'Previous audio backup',
        accept: '.sushe-audio',
        multiple: restore,
        hint: restore
          ? '.sushe-audio · One or more files'
          : '.sushe-audio · One file',
      })}
      <p class="settings-description">${restore ? 'Files already on disk will be skipped. Keep this window open during upload.' : 'Select the latest completed backup. Only its index is read. Keep the full file and every increment.'}</p>
    </div>
  </div>
  <div class="hidden" data-progress>
    <span class="settings-label" data-label></span>
    <p class="settings-description" data-message></p>
    <progress class="transfer-progress" max="100" aria-label="Audio backup transfer"></progress>
  </div>
  <p class="settings-error mt-3 hidden" role="alert"></p>`;
}

function transferDialog(options, restore) {
  const controller = new AbortController();
  let running = false;
  const { modal, close } = options.createSettingsModalBase({
    id: 'audioBackupModal',
    eyebrow: 'Admin · Private audio',
    maxWidth: '500px',
    size: 'sm',
    title: restore ? 'Restore audio' : 'Download audio backup',
    bodyHtml: dialogContent(restore),
    appendToBody: true,
    footerHtml: `<button class="btn-modal-cancel" data-cancel>Cancel</button>
      <button class="btn-primary" data-start>${restore ? 'Restore audio' : 'Download backup'}</button>`,
    onClose: () => {
      controller.abort();
      if (restore && running) void options.checkIntegrity();
    },
  });
  const get = (selector) => modal.querySelector(selector);
  const cancel = get('[data-cancel]');
  const start = get('[data-start]');
  const kind = get('select');
  const input = get('input');
  const error = get('[role="alert"]');
  const progress = createTransferProgress({
    bar: get('progress'),
    text: get('[data-message]'),
    action: restore ? 'Uploading backup' : 'Downloading backup',
  });
  function update() {
    const needsFile = restore || kind.value === 'incremental';
    get('[data-source]').classList.toggle('hidden', !needsFile);
    start.disabled = needsFile && !input.files.length;
    error.classList.add('hidden');
  }
  cancel.addEventListener('click', close);
  kind?.addEventListener('change', update);
  bindFilePicker(input, (files) => {
    update();
    if (!restore && files.length > 1) {
      error.textContent = 'Choose one previous audio backup.';
      error.classList.remove('hidden');
    }
  });
  update();
  start.addEventListener('click', async () => {
    const transfer = {
      ...options,
      signal: controller.signal,
      progress,
      label: get('[data-label]'),
    };
    running = true;
    start.disabled = true;
    get('[data-options]').classList.add('hidden');
    start.classList.add('hidden');

    cancel.textContent = restore ? 'Stop' : 'Close';
    error.classList.add('hidden');
    get('[data-progress]').classList.remove('hidden');
    try {
      if (restore) await restoreAudio(transfer, Array.from(input.files));
      else
        await downloadAudio(
          transfer,
          kind.value === 'full' ? null : input.files[0]
        );
      get('[data-label]').textContent = restore
        ? 'Restore finished'
        : 'Download finished';
      cancel.textContent = 'Done';
      cancel.className = 'btn-primary';
    } catch (err) {
      if (controller.signal.aborted) return;
      get('[data-progress]').classList.add('hidden');
      error.textContent =
        err.message || 'Audio transfer interrupted. Please retry.';
      error.classList.remove('hidden');
      get('[data-options]').classList.remove('hidden');
      start.classList.remove('hidden');
      start.disabled = false;
      cancel.textContent = 'Cancel';
      if (restore) void options.checkIntegrity();
    } finally {
      running = false;
    }
  });
}

export function attachAudioBackup({ doc, apiCall, createSettingsModalBase }) {
  const task = doc.getElementById('settings-backup');
  const status = doc.getElementById('audioIntegrity');
  if (!task || !status) return;
  const check = doc.getElementById('checkAudioIntegrityBtn');
  async function checkIntegrity() {
    check.disabled = true;
    status.textContent = 'Checking audio files…';
    try {
      const counts = await apiCall(audioBackupUrl + '/integrity');
      const { total, missing, invalid, orphans } = counts;
      status.innerHTML = metrics([
        ['Recordings', total],
        ['Missing', missing],
        ['Wrong size', invalid],
        ['Orphaned', orphans],
      ]);
      if (missing || invalid || orphans) {
        const detail = doc.createElement('p');
        detail.className = 'settings-description mt-2';
        detail.textContent = [
          missing ? 'Restore missing recordings from an audio backup.' : '',
          invalid ? 'Inspect invalid files on disk before restoring.' : '',
          orphans ? 'Orphaned files have no matching database entry.' : '',
        ]
          .filter(Boolean)
          .join(' ');
        status.appendChild(detail);
      }
      return counts;
    } catch {
      status.textContent = 'Could not check audio storage. Try again.';
    } finally {
      check.disabled = false;
    }
  }
  const options = { doc, apiCall, createSettingsModalBase, checkIntegrity };
  check.addEventListener('click', checkIntegrity);
  task.addEventListener('toggle', () => {
    if (task.open) void checkIntegrity();
  });
  doc
    .getElementById('downloadAudioBackupBtn')
    .addEventListener('click', () => transferDialog(options, false));
  doc
    .getElementById('restoreAudioBackupBtn')
    .addEventListener('click', () => transferDialog(options, true));
}
