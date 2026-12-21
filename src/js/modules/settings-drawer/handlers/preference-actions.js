import { accentCssVarMap } from '../../../utils/color-utils.js';
import { accentName, syncAccentSwatches } from '../accent-swatches.js';
import { formatExample, serviceDetails } from '../renderers/core-renderers.js';
import { updateUserPreferences } from '../../state-events.js';
import { updateCurrentUser } from '../../app-state.js';
import { createKeyedTaskQueue } from '../../../utils/keyed-task-queue.js';

const preferences = {
  musicService: ['music-service', 'music service'],
  accentColor: ['accent-color', 'accent color'],
  timeFormat: ['time-format', 'time format'],
  dateFormat: ['date-format', 'date format'],
};

function syncProblem(response) {
  const failed = response?.data?.errors?.map((error) => error.source) || [];
  if (failed.length === 1 && failed[0] === 'spotify')
    return 'Your lists synced, but Spotify could not sync. Try again.';
  if (!response?.success || failed.length)
    return 'Could not sync all listening data. Try again.';
  return '';
}

export function createSettingsPreferenceActions(deps = {}) {
  const doc = deps.doc || globalThis.document;
  const updateUser = deps.updateCurrentUser || updateCurrentUser;
  const {
    categoryData,
    showConfirmation,
    apiCall,
    showToast,
    loadCategoryData,
  } = deps;
  const enqueue = createKeyedTaskQueue();
  const latest = new Map();
  const el = (id) => doc.getElementById(id);
  let syncing = false;

  function text(id, value) {
    const node = el(id);
    if (node) node.textContent = value;
  }

  async function handleDisconnect(service) {
    const name = service === 'spotify' ? 'Spotify' : 'Tidal';
    const confirmed = await showConfirmation(
      `Disconnect ${name}`,
      `Disconnect ${name} from your account?`,
      'This removes access to playback and playlist export through this service.',
      'Disconnect'
    );
    if (!confirmed) return;
    try {
      await apiCall(`/auth/${service}/disconnect`, { method: 'POST' });
      updateUserPreferences({ [`${service}Auth`]: false }, { updateUser });
      if (categoryData.integrations?.musicService === service)
        await save('musicService', '');
      showToast(`${name} disconnected successfully`, 'success');
      await loadCategoryData('integrations');
    } catch {
      showToast(`Failed to disconnect ${name}`, 'error');
    }
  }

  function updateDisplay(key, value) {
    const input = el(key === 'accentColor' ? key : key + 'Select');
    if (input) input.value = value;
    if (key === 'accentColor') {
      syncAccentSwatches(el('accentSwatches'), value);
      text('accentName', accentName(value));
      text('accentHex', value.toUpperCase());
    } else if (key === 'musicService') {
      const details = serviceDetails(categoryData.integrations);
      text('playbackHint', details.playback);
      text('playlistService', details.playlists);
    } else text(key + 'Example', formatExample(key, value));
  }

  function saveError(key, value, message) {
    const status = el(key + 'Status');
    showToast(message, 'error');
    if (!status) return;
    status.textContent = message + '. ';
    const retry = doc.createElement('button');
    retry.className = 'settings-button';
    retry.textContent = 'Retry';
    retry.addEventListener('click', () => save(key, value));
    status.append(retry);
  }

  function save(key, value) {
    const [path, label] = preferences[key];
    const category = key === 'musicService' ? 'integrations' : 'visual';
    const change = { [key]: value || null };
    const status = key + 'Status';
    latest.set(key, change);
    text(status, 'Saving…');
    return enqueue(key, async () => {
      try {
        const result = await apiCall('/settings/update-' + path, {
          method: 'POST',
          body: JSON.stringify(change),
        });
        if (result?.success === false) throw new Error(result.error);
        categoryData[category][key] = value;
        if (key === 'accentColor') {
          for (const [name, hex] of Object.entries(accentCssVarMap(value)))
            doc.documentElement.style.setProperty(name, hex);
        }
        updateUserPreferences(change, { updateUser });
        if (latest.get(key) !== change) return;
        updateDisplay(key, value);
        text(status, 'Saved');
        if (!el(status))
          showToast(`${label[0].toUpperCase() + label.slice(1)} updated!`);
      } catch {
        if (latest.get(key) !== change) return;
        updateDisplay(key, categoryData[category][key]);
        saveError(key, value, `Failed to update ${label}`);
      }
    });
  }

  async function handleSyncPreferences() {
    const button = el('syncPreferencesBtn');
    if (!button || syncing) return;
    syncing = true;
    button.disabled = true;
    text('syncText', 'Syncing…');
    text('profileSyncStatus', '');
    try {
      const result = await apiCall('/api/preferences/sync', { method: 'POST' });
      const problem = syncProblem(result);
      categoryData.preferences.syncError = problem;
      if (problem) showToast(problem, 'error');
      else showToast('Listening profile synced', 'success');
      const reloads = [loadCategoryData('preferences')];
      if (categoryData.stats) reloads.push(loadCategoryData('stats'));
      await Promise.all(reloads);
    } catch {
      const message = 'Could not sync your listening profile. Try again.';
      categoryData.preferences.syncError = message;
      text('profileSyncStatus', message);
      showToast(message, 'error');
    } finally {
      syncing = false;
      button.disabled = false;
      text('syncText', 'Sync now');
    }
  }

  function handleSetTimeRange(service, range) {
    if (categoryData.preferences) categoryData.preferences.period = range;
    el(service + 'RangeButtons')
      ?.querySelectorAll('button')
      .forEach((button) => {
        button.setAttribute(
          'aria-pressed',
          String(button.getAttribute('data-range') === range)
        );
      });
    doc
      .querySelectorAll(`[data-service="${service}"][data-content]`)
      .forEach((section) => {
        if (section.getAttribute('data-range') === range)
          section.classList.remove('hidden');
        else section.classList.add('hidden');
      });
  }

  return {
    handleDisconnect,
    handleSyncPreferences,
    handleSetTimeRange,
    handleMusicServiceChange: (value) => save('musicService', value),
    handleAccentColorChange: (value) => save('accentColor', value),
    handleTimeFormatChange: (value) => save('timeFormat', value),
    handleDateFormatChange: (value) => save('dateFormat', value),
  };
}
