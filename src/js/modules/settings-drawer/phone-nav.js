import { gothicIcon } from '../../../../templates/gothic-icons.js';
import {
  settingsSections,
  signOut,
  sectionId,
} from '../../../../templates/settings-navigation.mjs';
import { escapeHtml } from '../../utils/html-utils.js';
import { accentName } from './accent-swatches.js';
import { DEFAULT_ACCENT } from '../../utils/color-utils.js';

export { accentName };

/**
 * One-line summaries for the section list, from what the page already
 * knows about the user (no extra requests).
 * @param {Object} user - current user
 * @param {Object} [extra]
 * @param {string} [extra.accent] - current accent (#rrggbb)
 * @returns {Record<string, string>}
 */
export function getSectionSummaries(user = {}, extra = {}) {
  const onOff = (name, on) => `${name} ${on ? 'connected' : 'off'}`;
  const role = user.role === 'admin' ? 'Administrator' : 'Member';
  const accent = extra.accent || user.accentColor || DEFAULT_ACCENT;
  return {
    account: [user.username, role].filter(Boolean).join(' · '),
    integrations: [
      onOff('Spotify', Boolean(user.spotifyAuth)),
      onOff('Tidal', Boolean(user.tidalAuth)),
    ].join(' · '),
    visual: `${accentName(accent)} · ${user.timeFormat === '12h' ? '12' : '24'}-hour clock`,
    preferences: 'Listening profile and statistics',
    admin: 'Years, access and catalog tools',
  };
}

/**
 * The section list.
 * @param {Array<{id: string, label: string}>} sections
 * @param {Record<string, string>} summaries
 * @returns {string}
 */
export function renderSectionListHtml(sections, summaries) {
  const rows = sections
    .map(({ id, label }) => {
      const section = settingsSections.find((item) => item.id === id);
      return `
      ${section?.group ? `<h3 class="settings-group-title">${section.group}</h3>` : ''}
      <button type="button" class="g-settings-section" data-settings-section="${escapeHtml(id)}">
        <span class="g-settings-section-glyph" aria-hidden="true">${gothicIcon(section?.icon || 'settings', { size: 23 })}</span>
        <span class="g-settings-section-text">
          <span class="g-settings-section-name">${escapeHtml(label)}</span>
          <span class="g-settings-section-summary">${escapeHtml(summaries[id] || '')}</span>
        </span>
        <span class="g-settings-section-chevron" aria-hidden="true">${gothicIcon('right')}</span>
      </button>`;
    })
    .join('');
  return `<div class="g-settings-sections">${rows}</div>
    <div class="g-settings-home-foot">${signOut}</div>`;
}

/**
 * @param {Object} deps
 * @param {Document} [deps.doc]
 * @param {() => boolean} deps.isActive - Gothic on a phone
 * @param {() => Object} deps.getCurrentUser
 * @param {(id: string) => void} deps.openCategory - show a section's content
 */
export function createSettingsPhoneNav(deps) {
  const doc = deps.doc || globalThis.document;
  const { isActive, getCurrentUser, openCategory } = deps;

  let previousSection;
  const drawer = () => doc.getElementById('settingsDrawer');

  function sections() {
    return [...doc.querySelectorAll('.settings-nav-item[data-category]')].map(
      (btn) => ({ id: btn.dataset.category, label: btn.textContent.trim() })
    );
  }

  function currentAccent() {
    const value = doc.documentElement.style.getPropertyValue('--accent-color');
    return value ? value.trim() : '';
  }

  /** Header and list containers, added once to the shared drawer markup. */
  function ensureChrome() {
    const root = drawer();
    if (!root) return null;
    let home = root.querySelector('#settingsHome');
    if (!home) {
      home = doc.createElement('div');
      home.id = 'settingsHome';
      home.className = 'g-settings-home';
      home.addEventListener('click', (event) => {
        const row = event.target.closest?.('[data-settings-section]');
        if (row) openSection(row.dataset.settingsSection);
      });
      root.querySelector('.settings-drawer-content')?.prepend(home);

      const header = root.querySelector('.settings-drawer-header');
      const back = doc.createElement('button');
      back.type = 'button';
      back.className = 'g-settings-back';
      back.setAttribute('aria-label', 'All settings');
      back.innerHTML = gothicIcon('back', { size: 22 });
      back.addEventListener('click', () => {
        showHome();
        home
          .querySelector(`[data-settings-section="${previousSection}"]`)
          ?.focus();
      });
      header?.prepend(back);
    }
    return root;
  }

  function setTitle(text) {
    const title = drawer()?.querySelector('.settings-drawer-title');
    if (title) title.textContent = text;
  }

  /** Restore the desktop heading when the viewport widens. */
  function clearDrillDown() {
    const root = drawer();
    if (!root?.classList.contains('g-settings-in-section')) {
      root?.classList.remove('g-settings-at-home');
      return;
    }
    root.classList.remove('g-settings-in-section', 'g-settings-at-home');
    setTitle('Settings');
  }

  function showHome() {
    if (!isActive()) {
      clearDrillDown();
      return;
    }
    const root = ensureChrome();
    if (!root) return;
    const home = root.querySelector('#settingsHome');
    home.innerHTML = renderSectionListHtml(
      sections(),
      getSectionSummaries(getCurrentUser() || {}, { accent: currentAccent() })
    );
    root.classList.add('g-settings-at-home');
    root.classList.remove('g-settings-in-section');
    setTitle('Settings');
  }

  function openSection(id) {
    const root = ensureChrome();
    if (!root) return;
    const section = sections().find((s) => s.id === id);
    if (!section) return;
    root.classList.remove('g-settings-at-home');
    root.classList.add('g-settings-in-section');
    previousSection = id;
    setTitle(section.label);
    root.querySelector('.settings-drawer-title')?.focus?.();
    openCategory(id);
  }

  /** Crossing the phone breakpoint: drop or set up the drill-down. */
  function syncToViewport() {
    if (!isActive()) clearDrillDown();
    else if (drawer()?.classList.contains('open')) {
      const current = deps.getCurrentCategory?.();
      if (current) {
        ensureChrome();
        previousSection = sectionId(current);
        setTitle(
          sections().find((s) => s.id === previousSection)?.label || 'Settings'
        );
        drawer().classList.add('g-settings-in-section');
      } else showHome();
    }
  }

  return {
    showHome,
    syncToViewport,
    openSection,
    isInSection: () =>
      Boolean(drawer()?.classList.contains('g-settings-in-section')),
  };
}
