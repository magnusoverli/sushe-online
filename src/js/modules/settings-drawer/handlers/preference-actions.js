/**
 * Settings drawer preference/integration/visual actions.
 *
 * Owns integration disconnects, preference sync/range selection,
 * and visual formatting updates.
 */

import { accentCssVarMap } from '../../../utils/color-utils.js';
import { syncAccentSwatches } from '../accent-swatches.js';
import { updateUserPreferences } from '../../state-events.js';
import { updateCurrentUser } from '../../app-state.js';
import { createKeyedTaskQueue } from '../../../utils/keyed-task-queue.js';

export function createSettingsPreferenceActions(deps = {}) {
  const doc =
    deps.doc || (typeof document !== 'undefined' ? document : undefined);
  const updateUser = deps.updateCurrentUser || updateCurrentUser;
  // The interface is chosen server-side when a page renders, so switching
  // it means loading the page again.
  const reloadPage =
    deps.reloadPage ||
    (() => {
      if (typeof window !== 'undefined') window.location.reload();
    });

  const {
    categoryData,
    showConfirmation,
    apiCall: request,
    showToast,
    loadCategoryData,
  } = deps;
  const enqueue = createKeyedTaskQueue();
  const apiCall = (url, options) => enqueue(url, () => request(url, options));

  async function handleDisconnect(service) {
    const serviceName = service.charAt(0).toUpperCase() + service.slice(1);
    const confirmed = await showConfirmation(
      `Disconnect ${serviceName}`,
      `Are you sure you want to disconnect ${serviceName}?`,
      'Your listening data will no longer sync from this service.',
      'Disconnect'
    );

    if (!confirmed) return;

    try {
      await apiCall(`/auth/${service}/disconnect`, { method: 'POST' });
      updateUserPreferences({ [`${service}Auth`]: false }, { updateUser });
      showToast(`${serviceName} disconnected successfully`, 'success');
      await loadCategoryData('integrations');
    } catch (error) {
      console.error('Error disconnecting service:', error);
      showToast(`Failed to disconnect ${serviceName}`, 'error');
    }
  }

  async function handleMusicServiceChange(service) {
    try {
      const result = await apiCall('/settings/update-music-service', {
        method: 'POST',
        body: JSON.stringify({ musicService: service || null }),
      });

      if (result.success) {
        showToast('Music service updated!');
        if (categoryData.integrations) {
          categoryData.integrations.musicService = service || '';
        }
        updateUserPreferences(
          { musicService: service || null },
          { updateUser }
        );
      } else {
        showToast(result.error || 'Error updating music service', 'error');
      }
    } catch (error) {
      console.error('Error updating music service:', error);
      showToast('Error updating music service', 'error');
    }
  }

  async function handleSyncPreferences() {
    const syncBtn = doc.getElementById('syncPreferencesBtn');
    const syncIcon = doc.getElementById('syncIcon');
    const syncText = doc.getElementById('syncText');

    if (!syncBtn) return;

    syncBtn.disabled = true;
    if (syncIcon) {
      syncIcon.classList.add('fa-spin');
    }
    if (syncText) {
      syncText.textContent = 'Syncing...';
    }

    try {
      await apiCall('/api/preferences/sync', {
        method: 'POST',
      });

      showToast('Preferences synced successfully', 'success');
      categoryData.preferences = null;
      await loadCategoryData('preferences');
    } catch (error) {
      console.error('Error syncing preferences:', error);
      showToast('Failed to sync preferences', 'error');
    } finally {
      syncBtn.disabled = false;
      if (syncIcon) {
        syncIcon.classList.remove('fa-spin');
      }
      if (syncText) {
        syncText.textContent = 'Sync Now';
      }
    }
  }

  function handleSetTimeRange(service, range) {
    const buttonContainer = doc.getElementById(`${service}RangeButtons`);
    if (buttonContainer) {
      const buttons = buttonContainer.querySelectorAll('button');
      const activeClass =
        service === 'spotify'
          ? 'bg-green-600 text-white'
          : 'bg-red-600 text-white';
      const inactiveClass = 'bg-gray-700 text-gray-300 hover:bg-gray-600';

      buttons.forEach((btn) => {
        const btnRange = btn.getAttribute('data-range');
        const isActive = btnRange === range;

        btn.classList.remove(
          'bg-green-600',
          'bg-red-600',
          'bg-gray-700',
          'text-white',
          'text-gray-300',
          'hover:bg-gray-600'
        );

        if (isActive) {
          activeClass.split(' ').forEach((c) => btn.classList.add(c));
        } else {
          inactiveClass.split(' ').forEach((c) => btn.classList.add(c));
        }
      });
    }

    const allSections = doc.querySelectorAll(
      `[data-service="${service}"][data-content]`
    );
    allSections.forEach((section) => {
      const sectionRange = section.getAttribute('data-range');
      if (sectionRange === range) {
        section.classList.remove('hidden');
      } else {
        section.classList.add('hidden');
      }
    });
  }

  async function handleAccentColorChange(color) {
    try {
      await apiCall('/settings/update-accent-color', {
        method: 'POST',
        body: JSON.stringify({ accentColor: color }),
      });

      // Refresh the full derived accent set with the server's formulas
      // (shared accentCssVarMap), so accent-derived styles update live.
      const rootStyle = doc.documentElement.style;
      for (const [name, value] of Object.entries(accentCssVarMap(color))) {
        rootStyle.setProperty(name, value);
      }
      syncAccentSwatches(doc.getElementById('accentSwatches'), color);

      showToast('Accent color updated', 'success');

      if (categoryData.visual) {
        categoryData.visual.accentColor = color;
      }

      updateUserPreferences({ accentColor: color }, { updateUser });
    } catch (error) {
      console.error('Error updating accent color:', error);
      showToast('Failed to update accent color', 'error');

      const input = doc.getElementById('accentColor');
      if (input && categoryData.visual) {
        input.value = categoryData.visual.accentColor;
        syncAccentSwatches(
          doc.getElementById('accentSwatches'),
          categoryData.visual.accentColor
        );
      }
    }
  }

  async function handleTimeFormatChange(timeFormat) {
    try {
      await apiCall('/settings/update-time-format', {
        method: 'POST',
        body: JSON.stringify({ timeFormat }),
      });

      showToast('Time format updated', 'success');

      if (categoryData.visual) {
        categoryData.visual.timeFormat = timeFormat;
      }

      updateUserPreferences({ timeFormat }, { updateUser });
    } catch (error) {
      console.error('Error updating time format:', error);
      showToast('Failed to update time format', 'error');

      const select = doc.getElementById('timeFormatSelect');
      if (select && categoryData.visual) {
        select.value = categoryData.visual.timeFormat;
      }
    }
  }

  async function handleDateFormatChange(dateFormat) {
    try {
      await apiCall('/settings/update-date-format', {
        method: 'POST',
        body: JSON.stringify({ dateFormat }),
      });

      showToast('Date format updated', 'success');

      if (categoryData.visual) {
        categoryData.visual.dateFormat = dateFormat;
      }

      updateUserPreferences({ dateFormat }, { updateUser });
    } catch (error) {
      console.error('Error updating date format:', error);
      showToast('Failed to update date format', 'error');

      const select = doc.getElementById('dateFormatSelect');
      if (select && categoryData.visual) {
        select.value = categoryData.visual.dateFormat;
      }
    }
  }

  async function handleUiVariantChange(uiVariant) {
    try {
      await apiCall('/settings/update-ui-variant', {
        method: 'POST',
        body: JSON.stringify({ uiVariant }),
      });

      if (categoryData.visual) {
        categoryData.visual.uiVariant = uiVariant;
      }
      updateUser({ uiVariant });
      reloadPage();
    } catch (error) {
      console.error('Error updating interface:', error);
      showToast('Failed to switch interface', 'error');

      const select = doc.getElementById('uiVariantSelect');
      if (select && categoryData.visual) {
        select.value = categoryData.visual.uiVariant;
      }
    }
  }

  return {
    handleDisconnect,
    handleMusicServiceChange,
    handleSyncPreferences,
    handleSetTimeRange,
    handleAccentColorChange,
    handleTimeFormatChange,
    handleDateFormatChange,
    handleUiVariantChange,
  };
}
