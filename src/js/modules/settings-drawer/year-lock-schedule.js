import { timestamp } from './renderers/settings-elements.js';
import { escapeHtml } from '../../utils/html-utils.js';

export function localMinute(date) {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function parseLockTime(value, now = Date.now()) {
  const date = new Date(value);
  // Reject dates normalized by the browser, including skipped DST hours.
  if (
    !Number.isFinite(date.getTime()) ||
    localMinute(date) !== value ||
    date.getTime() <= now
  ) {
    return null;
  }
  return date.toISOString();
}

function scheduleLabel(lockAt) {
  if (!lockAt) return 'Schedule lock';
  const date = timestamp(lockAt, undefined, true);
  return `Edit lock · ${date}`;
}

export function renderLockSchedule(year, status) {
  return `<button class="settings-button aggregate-schedule-lock" data-year="${year}"
    ${status.locked ? 'hidden' : ''}>${escapeHtml(scheduleLabel(status.lockAt))}</button>`;
}

export function syncLockSchedule(doc, item, locked, lockAt) {
  item.status = { ...item.status, locked, lockAt };
  const button = doc.querySelector(
    `.aggregate-schedule-lock[data-year="${item.year}"]`
  );
  if (!button) return;
  button.hidden = locked;
  button.textContent = scheduleLabel(lockAt);
  const panel = button.closest('.aggregate-year-content');
  if (panel && !panel.classList.contains('hidden'))
    panel.style.maxHeight = 'none';
}

export function openLockSchedule(item, deps) {
  const {
    doc,
    apiCall,
    createSettingsModalBase,
    showToast,
    refreshLockedYearStatus,
  } = deps;
  const { year, status = {} } = item;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { modal, close } = createSettingsModalBase({
    id: 'yearLockSchedule',
    title: `Lock ${year} main lists`,
    eyebrow: 'Admin · Yearly lists',
    appendToBody: true,
    size: 'sm',
    bodyHtml: `
      <p class="settings-description">Everyone’s ${year} main list becomes read-only at the deadline. Other lists stay editable. ${status.lockAt ? 'Saving replaces the current deadline. Cancel the schedule to keep lists editable.' : ''}</p>
      <div>
        <label class="settings-label" for="yearLockTime">Date and time (${escapeHtml(zone)})</label>
        <input class="settings-input block w-full min-w-0 mt-2 scheme-dark" type="datetime-local" id="yearLockTime" required>
        <p role="alert" class="text-danger text-sm mt-2 empty:hidden"></p>
      </div>
      ${status.lockAt ? '<button class="settings-button mt-3" data-remove-schedule>Cancel schedule</button>' : ''}`,
    footerHtml: `
      <button class="btn-modal-cancel" data-dismiss>Close</button>
      <button class="btn-primary" data-save-schedule>${status.lockAt ? 'Save changes' : 'Schedule lock'}</button>`,
  });
  const input = modal.querySelector('input');
  const error = modal.querySelector('[role="alert"]');
  const save = modal.querySelector('[data-save-schedule]');
  const remove = modal.querySelector('[data-remove-schedule]');
  if (status.lockAt) input.value = localMinute(new Date(status.lockAt));
  input.min = localMinute(new Date());
  input.addEventListener('input', () => {
    error.textContent = '';
  });
  modal.querySelector('[data-dismiss]').addEventListener('click', close);
  remove?.addEventListener('click', () => submit(null));
  save.addEventListener('click', () => {
    const lockAt = parseLockTime(input.value);
    if (lockAt) return submit(lockAt);
    error.textContent = 'Choose a valid date and time in the future.';
    input.focus();
  });

  async function submit(lockAt) {
    save.disabled = true;
    if (remove) remove.disabled = true;
    try {
      await apiCall(`/api/aggregate-list/${year}/lock-schedule`, {
        method: 'PUT',
        body: JSON.stringify({ lockAt }),
      });
    } catch (err) {
      error.textContent =
        err.data?.error || err.message || 'Could not update the schedule.';
      save.disabled = false;
      if (remove) remove.disabled = false;
      if (err.code === 'YEAR_LOCKED') await refreshLockedYearStatus?.(year);
      return;
    }
    syncLockSchedule(doc, item, false, lockAt);
    close();
    showToast(
      lockAt
        ? `Lock scheduled for ${year} main lists`
        : `Lock schedule cancelled for ${year}`,
      'success'
    );
    await refreshLockedYearStatus?.(year);
  }
}
