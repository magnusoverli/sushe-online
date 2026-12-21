import {
  settingsSections,
  sectionId,
} from '../../../../templates/settings-navigation.mjs';
import { retry, switchButtons } from './renderers/settings-elements.js';

const reports = [
  ['preferences', 'Listening profile'],
  ['stats', 'Statistics'],
];

export function createSectionView({ doc = document, navigate, refresh }) {
  const scroll = new Map();
  let admin = {};
  let focusReport = false;

  function remember() {
    const el = doc.getElementById('settingsCategoryContent');
    if (!el?.dataset.category || el.hasAttribute('data-loading')) return;
    scroll.set(el.dataset.category, el.parentElement.scrollTop);
    if (el.dataset.category !== 'admin') return;
    admin = {
      groups: [...el.querySelectorAll('details[id][open]')].map(
        (item) => item.id
      ),
      years: [
        ...el.querySelectorAll('.aggregate-year-toggle[aria-expanded="true"]'),
      ].map((item) => item.dataset.year),
      inputs: [...el.querySelectorAll('[data-edited]')].map((input) => [
        input.id,
        input.value,
      ]),
    };
  }

  function restoreAdmin(el) {
    for (const id of admin.groups || []) {
      const group = doc.getElementById(id);
      if (group) group.open = true;
    }
    for (const year of admin.years || []) {
      el.querySelector(`.aggregate-year-toggle[data-year="${year}"]`)?.click();
    }
    el.querySelectorAll(
      'input[id]:is([type="number"],[type="search"]),select[id]'
    ).forEach((input) =>
      input.addEventListener('input', () => {
        input.dataset.edited = 'true';
      })
    );
    for (const [id, value] of admin.inputs || []) {
      const input = doc.getElementById(id);
      if (input) {
        input.dataset.draft = value;
        input.value = value;
        input.dispatchEvent(new doc.defaultView.Event('input'));
      }
    }
  }

  function show(category, html, attach) {
    const el = doc.getElementById('settingsCategoryContent');
    if (!el) return;
    const focused = el.contains(doc.activeElement) ? doc.activeElement : null;
    const active = focused?.id;
    const focusRetry = focused?.hasAttribute('data-retry-settings');
    const id = sectionId(category);
    const title = settingsSections.find((section) => section.id === id).label;
    remember();
    el.dataset.category = category;
    el.removeAttribute('aria-busy');
    el.removeAttribute('data-loading');
    el.innerHTML = `<h3 class="settings-section-title" tabindex="-1">${title}</h3>
      ${id === 'preferences' ? switchButtons('Insights', reports, category, 'report') : ''}
      ${html}`;
    attach?.();
    if (category === 'admin') restoreAdmin(el);
    el.querySelectorAll('[data-report]').forEach((button) =>
      button.addEventListener('click', () => {
        if (button.dataset.report === category) return;
        focusReport = true;
        navigate(button.dataset.report);
      })
    );
    el.querySelectorAll('[data-retry-settings]').forEach((button) =>
      button.addEventListener('click', () => refresh(category))
    );
    el.querySelector('[data-open-profile]')?.addEventListener('click', () =>
      navigate('preferences', true)
    );
    el.parentElement.scrollTop = scroll.get(category) || 0;
    if (focusReport || focused?.dataset.report)
      el.querySelector('[data-report][aria-pressed=true]')?.focus();
    else if (active) doc.getElementById(active)?.focus({ preventScroll: true });
    else if (focusRetry)
      el.querySelector('[data-retry-settings], button')?.focus();
    focusReport = false;
  }

  function loading(category) {
    const el = doc.getElementById('settingsCategoryContent');
    if (!el) return;
    if (el.dataset.category !== category) {
      show(
        category,
        '<p class="settings-description" role="status">Loading…</p>'
      );
      el.setAttribute('data-loading', '');
    }
    el.setAttribute('aria-busy', 'true');
  }

  return {
    show,
    loading,
    error: (category) => show(category, retry('Could not load settings.')),
  };
}
