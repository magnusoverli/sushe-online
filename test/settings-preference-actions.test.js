const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');

// Current user updates applied to the fake window object.
const withUser = (win) => ({
  win,
  updateCurrentUser: (patch) => {
    if (win.currentUser) Object.assign(win.currentUser, patch);
  },
});

function createClassList(initial = []) {
  const set = new Set(initial);
  return {
    add(...classes) {
      classes.forEach((c) => set.add(c));
    },
    remove(...classes) {
      classes.forEach((c) => set.delete(c));
    },
    has(className) {
      return set.has(className);
    },
  };
}

function createElement(overrides = {}) {
  return {
    value: '',
    disabled: false,
    textContent: '',
    classList: createClassList(),
    dataset: {},
    querySelectorAll() {
      return [];
    },
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    getAttribute(name) {
      return this.attributes?.[name] || null;
    },
    ...overrides,
  };
}

function createDocument({ ids = {}, sections = [] } = {}) {
  return {
    documentElement: {
      style: {
        setPropertyCalls: [],
        setProperty(name, value) {
          this.setPropertyCalls.push([name, value]);
        },
      },
    },
    getElementById(id) {
      return ids[id] || null;
    },
    querySelectorAll(selector) {
      if (selector.includes('[data-content]')) return sections;
      return [];
    },
  };
}

describe('settings preference actions', () => {
  let createSettingsPreferenceActions;

  beforeEach(async () => {
    const module =
      await import('../src/js/modules/settings-drawer/handlers/preference-actions.js');
    createSettingsPreferenceActions = module.createSettingsPreferenceActions;
  });

  it('confirms disconnect and uses a CSRF-protected POST', async () => {
    const win = { location: { href: '' } };
    const prompts = [];
    const calls = [];

    const { handleDisconnect } = createSettingsPreferenceActions({
      doc: createDocument(),
      ...withUser(win),
      categoryData: {},
      showConfirmation: async (...args) => {
        prompts.push(args);
        return true;
      },
      apiCall: async (...args) => {
        calls.push(args);
        return {};
      },
      showToast: () => {},
      loadCategoryData: async () => {},
    });

    await handleDisconnect('spotify');

    assert.strictEqual(win.location.href, '');
    assert.deepStrictEqual(calls, [
      ['/auth/spotify/disconnect', { method: 'POST' }],
    ]);
    assert.match(prompts[0][0], /Disconnect Spotify/);
  });

  it('updates music service cache and current user on success', async () => {
    const categoryData = { integrations: { musicService: '' } };
    const win = { currentUser: { musicService: null } };
    const apiCalls = [];
    const toasts = [];

    const { handleMusicServiceChange } = createSettingsPreferenceActions({
      doc: createDocument(),
      ...withUser(win),
      categoryData,
      showConfirmation: async () => true,
      apiCall: async (...args) => {
        apiCalls.push(args);
        return { success: true };
      },
      showToast: (...args) => toasts.push(args),
      loadCategoryData: async () => {},
    });

    await handleMusicServiceChange('qobuz');

    assert.deepStrictEqual(apiCalls[0], [
      '/settings/update-music-service',
      { method: 'POST', body: JSON.stringify({ musicService: 'qobuz' }) },
    ]);
    assert.strictEqual(categoryData.integrations.musicService, 'qobuz');
    assert.strictEqual(win.currentUser.musicService, 'qobuz');
    assert.deepStrictEqual(toasts[0], ['Music service updated!']);
  });

  it('syncs preferences and reloads preferences category data', async () => {
    const syncBtn = createElement();
    const syncIcon = createElement();
    const syncText = createElement({ textContent: 'Sync Now' });
    const categoryData = { preferences: { hasData: true } };
    const loadCalls = [];

    const { handleSyncPreferences } = createSettingsPreferenceActions({
      doc: createDocument({
        ids: {
          syncPreferencesBtn: syncBtn,
          syncIcon,
          syncText,
        },
      }),
      ...withUser({}),
      categoryData,
      showConfirmation: async () => true,
      apiCall: async () => ({ success: true }),
      showToast: () => {},
      loadCategoryData: async (categoryId) => loadCalls.push(categoryId),
    });

    await handleSyncPreferences();

    assert.strictEqual(syncBtn.disabled, false);
    assert.strictEqual(syncText.textContent, 'Sync now');
    assert.strictEqual(syncIcon.classList.has('fa-spin'), false);
    assert.strictEqual(categoryData.preferences.hasData, true);
    assert.deepStrictEqual(loadCalls, ['preferences']);
  });

  it('reports partial sync and refreshes both cached reports', async () => {
    const loaded = [];
    const toasts = [];
    const categoryData = { preferences: {}, stats: {} };
    const actions = createSettingsPreferenceActions({
      doc: createDocument({ ids: { syncPreferencesBtn: createElement() } }),
      categoryData,
      apiCall: async () => ({
        success: false,
        data: { errors: [{ source: 'spotify' }] },
      }),
      loadCategoryData: async (id) => loaded.push(id),
      showToast: (...args) => toasts.push(args),
    });
    await Promise.all([
      actions.handleSyncPreferences(),
      actions.handleSyncPreferences(),
    ]);
    assert.deepStrictEqual(loaded, ['preferences', 'stats']);
    assert.match(categoryData.preferences.syncError, /Spotify/);
    assert.deepStrictEqual(
      toasts.map(([, type]) => type),
      ['error']
    );
  });

  it('restores the persisted service when saving a new choice fails', async () => {
    const select = createElement({ value: 'qobuz' });
    const actions = createSettingsPreferenceActions({
      doc: createDocument({ ids: { musicServiceSelect: select } }),
      categoryData: { integrations: { musicService: 'spotify' } },
      apiCall: async () => ({ success: false }),
      showToast: () => {},
    });
    await actions.handleMusicServiceChange('qobuz');
    assert.strictEqual(select.value, 'spotify');
  });

  it('toggles active range button and section visibility', () => {
    const spotifyShortBtn = createElement({
      attributes: { 'data-range': 'short_term' },
    });
    const spotifyMediumBtn = createElement({
      attributes: { 'data-range': 'medium_term' },
    });
    const spotifyRangeButtons = createElement({
      querySelectorAll() {
        return [spotifyShortBtn, spotifyMediumBtn];
      },
    });

    const shortSection = createElement({
      attributes: { 'data-range': 'short_term' },
      classList: createClassList(),
    });
    const mediumSection = createElement({
      attributes: { 'data-range': 'medium_term' },
      classList: createClassList(['hidden']),
    });

    const { handleSetTimeRange } = createSettingsPreferenceActions({
      doc: createDocument({
        ids: { spotifyRangeButtons },
        sections: [shortSection, mediumSection],
      }),
      ...withUser({}),
      categoryData: {},
      showConfirmation: async () => true,
      apiCall: async () => ({}),
      showToast: () => {},
      loadCategoryData: async () => {},
    });

    handleSetTimeRange('spotify', 'medium_term');

    assert.strictEqual(spotifyMediumBtn.attributes['aria-pressed'], 'true');
    assert.strictEqual(spotifyShortBtn.attributes['aria-pressed'], 'false');
    assert.strictEqual(mediumSection.classList.has('hidden'), false);
    assert.strictEqual(shortSection.classList.has('hidden'), true);
  });

  it('reverts accent color input on save error', async () => {
    const accentColorInput = createElement({ value: '#ffffff' });
    const doc = createDocument({ ids: { accentColor: accentColorInput } });
    const categoryData = { visual: { accentColor: '#123456' } };
    const toasts = [];

    const { handleAccentColorChange } = createSettingsPreferenceActions({
      doc,
      ...withUser({ currentUser: {} }),
      categoryData,
      showConfirmation: async () => true,
      apiCall: async () => {
        throw new Error('save failed');
      },
      showToast: (...args) => toasts.push(args),
      loadCategoryData: async () => {},
    });

    await handleAccentColorChange('#abcdef');

    assert.deepStrictEqual(toasts[0], [
      'Failed to update accent color',
      'error',
    ]);
    assert.strictEqual(accentColorInput.value, '#123456');
  });
});
