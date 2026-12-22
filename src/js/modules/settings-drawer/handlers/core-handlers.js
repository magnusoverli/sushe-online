/**
 * Core settings drawer handler wiring.
 *
 * Keeps event listener attachment separate from drawer orchestration.
 */

export function createSettingsCoreHandlers(deps = {}) {
  const doc =
    deps.doc || (typeof document !== 'undefined' ? document : undefined);
  const win =
    deps.win || (typeof window !== 'undefined' ? window : { location: {} });

  const {
    categoryData,
    loadCategoryData,
    handleEditEmail,
    handleSaveEmail,
    handleCancelEmail,
    handleChangePassword,
    handleEditUsername,
    handleSaveUsername,
    handleCancelUsername,
    handleRequestAdmin,
    handleDisconnect,
    handleMusicServiceChange,
    handleAccentColorChange,
    handleTimeFormatChange,
    handleDateFormatChange,
    toggleColumnVisibility,
    handleSyncPreferences,
    handleSetTimeRange,
  } = deps;

  function bindEditor(name, save, cancel) {
    const input = doc.getElementById(name.toLowerCase() + 'Input');
    if (!input) return;
    input.addEventListener('input', () => {
      categoryData.account['temp' + name] = input.value;
      input.removeAttribute('aria-invalid');
      doc.getElementById(input.id + 'Error').textContent = '';
    });
    input.addEventListener('keydown', (event) => {
      if (event.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'Enter') save();
      else cancel();
    });
  }

  function attachAccountHandlers() {
    bindEditor('Email', handleSaveEmail, handleCancelEmail);
    bindEditor('Username', handleSaveUsername, handleCancelUsername);
    const changeEmailBtn = doc.getElementById('changeEmailBtn');
    const saveEmailBtn = doc.getElementById('saveEmailBtn');
    const cancelEmailBtn = doc.getElementById('cancelEmailBtn');
    const changePasswordBtn = doc.getElementById('changePasswordBtn');
    const editUsernameBtn = doc.getElementById('editUsernameBtn');
    const saveUsernameBtn = doc.getElementById('saveUsernameBtn');
    const cancelUsernameBtn = doc.getElementById('cancelUsernameBtn');
    const requestAdminBtn = doc.getElementById('requestAdminBtn');

    if (changeEmailBtn) {
      changeEmailBtn.addEventListener('click', handleEditEmail);
    }

    if (saveEmailBtn) {
      saveEmailBtn.addEventListener('click', handleSaveEmail);
    }

    if (cancelEmailBtn) {
      cancelEmailBtn.addEventListener('click', handleCancelEmail);
    }

    if (changePasswordBtn) {
      changePasswordBtn.addEventListener('click', handleChangePassword);
    }

    if (editUsernameBtn) {
      editUsernameBtn.addEventListener('click', handleEditUsername);
    }

    if (saveUsernameBtn) {
      saveUsernameBtn.addEventListener('click', handleSaveUsername);
    }

    if (cancelUsernameBtn) {
      cancelUsernameBtn.addEventListener('click', handleCancelUsername);
    }

    if (requestAdminBtn) {
      requestAdminBtn.addEventListener('click', handleRequestAdmin);
    }
  }

  function attachIntegrationsHandlers() {
    const connect = (service, force = false) => {
      const query = new URLSearchParams({ returnTo: '/#music-services' });
      if (force) query.set('force', 'true');
      win.location.href = `/auth/${service}?${query}`;
    };
    const connectSpotifyBtn = doc.getElementById('connectSpotifyBtn');
    const reauthorizeSpotifyBtn = doc.getElementById('reauthorizeSpotifyBtn');
    const disconnectSpotifyBtn = doc.getElementById('disconnectSpotifyBtn');
    const connectTidalBtn = doc.getElementById('connectTidalBtn');
    const disconnectTidalBtn = doc.getElementById('disconnectTidalBtn');

    if (connectSpotifyBtn) {
      connectSpotifyBtn.addEventListener('click', () => {
        connect('spotify');
      });
    }

    if (reauthorizeSpotifyBtn) {
      reauthorizeSpotifyBtn.addEventListener('click', () => {
        connect('spotify', true);
      });
    }

    if (disconnectSpotifyBtn) {
      disconnectSpotifyBtn.addEventListener('click', () =>
        handleDisconnect('spotify')
      );
    }

    if (connectTidalBtn) {
      connectTidalBtn.addEventListener('click', () => {
        connect('tidal');
      });
    }

    if (disconnectTidalBtn) {
      disconnectTidalBtn.addEventListener('click', () =>
        handleDisconnect('tidal')
      );
    }

    doc
      .getElementById('settingsCategoryContent')
      ?.querySelectorAll('.settings-options')
      .forEach((options) => {
        options.addEventListener('focusout', (event) => {
          if (!options.contains(event.relatedTarget)) options.open = false;
        });
        options.addEventListener('keydown', (event) => {
          if (event.key !== 'Escape' || !options.open) return;
          event.preventDefault();
          options.open = false;
          options.querySelector('summary').focus();
        });
      });

    doc
      .getElementById('myAudioSettings')
      ?.addEventListener('click', async () => {
        const { openAudio } = await import('../../my-audio/dialog.js');
        openAudio();
      });
    const musicServiceSelect = doc.getElementById('musicServiceSelect');
    if (musicServiceSelect) {
      musicServiceSelect.addEventListener('change', (e) => {
        handleMusicServiceChange(e.target.value);
      });
    }
  }

  function showColumnSaveStatus() {
    const status = doc.getElementById('columnsStatus');
    if (!status) return;
    const message = deps.getColumnSaveStatus();
    status.textContent = message;
    if (message === 'Unsaved changes') {
      const retry = doc.createElement('button');
      retry.className = 'settings-button ml-2';
      retry.textContent = 'Retry';
      retry.addEventListener('click', deps.saveColumnVisibility);
      status.append(retry);
    }
  }

  function attachVisualHandlers() {
    showColumnSaveStatus();
    const accentColorInput = doc.getElementById('accentColor');
    if (accentColorInput) {
      accentColorInput.addEventListener('change', (e) => {
        handleAccentColorChange(e.target.value);
      });
    }

    const accentSwatches = doc.getElementById('accentSwatches');
    accentSwatches
      ?.querySelectorAll('[data-accent-swatch]')
      .forEach((swatch) => {
        swatch.addEventListener('click', () => {
          const color = swatch.getAttribute('data-accent-swatch');
          if (accentColorInput) accentColorInput.value = color;
          handleAccentColorChange(color);
        });
      });

    const timeFormatSelect = doc.getElementById('timeFormatSelect');
    if (timeFormatSelect) {
      timeFormatSelect.addEventListener('change', (e) => {
        handleTimeFormatChange(e.target.value);
      });
    }

    const dateFormatSelect = doc.getElementById('dateFormatSelect');
    if (dateFormatSelect) {
      dateFormatSelect.addEventListener('change', (e) => {
        handleDateFormatChange(e.target.value);
      });
    }

    const columnToggles = doc.getElementById('columnVisibilityToggles');
    if (columnToggles) {
      columnToggles
        .querySelectorAll('input[data-settings-column-id]')
        .forEach((cb) => {
          cb.addEventListener('change', () => {
            toggleColumnVisibility(cb.dataset.settingsColumnId, cb.checked);
          });
        });
    }
  }

  function attachPreferencesHandlers() {
    const root = doc.getElementById('settingsCategoryContent');
    const breakdowns = root?.querySelectorAll('[data-breakdown]');
    breakdowns?.forEach((button) =>
      button.addEventListener('click', () => {
        categoryData.preferences.breakdown = button.dataset.breakdown;
        breakdowns.forEach((item) =>
          item.setAttribute('aria-pressed', String(item === button))
        );
        root.querySelectorAll('[data-ranking]').forEach((panel) => {
          panel.hidden = panel.dataset.ranking !== button.dataset.breakdown;
        });
      })
    );
    const syncBtn = doc.getElementById('syncPreferencesBtn');
    if (syncBtn) {
      syncBtn.addEventListener('click', handleSyncPreferences);
    }

    const spotifyRangeButtons = doc.getElementById('spotifyRangeButtons');
    if (spotifyRangeButtons) {
      spotifyRangeButtons.querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', () => {
          const service = btn.getAttribute('data-service');
          const range = btn.getAttribute('data-range');
          handleSetTimeRange(service, range);
        });
      });
    }
  }

  function attachStatsHandlers() {
    const button = doc.getElementById('refreshStatsBtn');
    button?.addEventListener('click', async () => {
      button.disabled = true;
      button.textContent = 'Refreshing…';
      await loadCategoryData('stats');
    });
  }

  return {
    showColumnSaveStatus,
    attachAccountHandlers,
    attachIntegrationsHandlers,
    attachVisualHandlers,
    attachPreferencesHandlers,
    attachStatsHandlers,
  };
}
