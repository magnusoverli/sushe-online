import {
  createReleaseLoader,
  hasReleaseMonth,
  monthName,
} from './release-months.js';
import { stateEvents } from './state-events.js';
import { onViewportChange } from '../utils/viewport.js';

// A month is a selection in the sidebar only. It never has a list ID.
export function createReleaseMonthView(deps) {
  const { getLists, getAlbumDisplay, enterView, toggleMobileLists } = deps;
  const loadMonths = createReleaseLoader(deps);
  const expanded = new Map();
  const generations = new Map();
  let active = null;

  function clearSelection() {
    if (!active) return;
    active = null;
    getAlbumDisplay().deactivate();
  }

  function select(groupId, year, month) {
    active = { groupId, year, month };
    enterView(`${monthName(month)} ${year}`);
    refresh(groupId, year);
  }

  function updateActiveState(container) {
    container.querySelectorAll('[data-release-month]').forEach((button) => {
      const selected =
        active &&
        button.dataset.releaseMonth === `${active.year}-${active.month}`;
      button.classList.toggle('active', Boolean(selected));
      if (selected) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
  }

  function renderMonths(panel, groupId, year, months) {
    const signature = JSON.stringify(
      [...months].map(([month, items]) => [month, items.length])
    );
    if (panel.dataset.signature === signature) return;
    panel.dataset.signature = signature;
    panel.replaceChildren();
    for (const [month, items] of months) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'release-month-btn sidebar-leaf text-gray-300';
      button.dataset.releaseMonth = `${year}-${month}`;
      button.innerHTML = `<span class="sidebar-label">${monthName(month)}</span>
        <span class="sidebar-count">${items.length}</span>`;
      button.onclick = () => {
        select(groupId, year, month);
        if (panel.closest('#mobileListNav')) toggleMobileLists();
      };
      panel.appendChild(button);
    }
    updateActiveState(panel);
  }

  function showMessage(container, message) {
    getAlbumDisplay().deactivate();
    const text = document.createElement('p');
    text.className = 'text-center text-gray-400 mt-20 px-4';
    text.textContent = message;
    container.replaceChildren(text);
  }

  async function refresh(groupId, year) {
    const generation = Symbol();
    generations.set(groupId, generation);
    const panels = () =>
      document.querySelectorAll(`[data-months-panel="${year}"]`);
    const container = document.getElementById('albumContainer');
    try {
      const months = await loadMonths(groupId, year);
      if (generations.get(groupId) !== generation) return;
      if (expanded.has(groupId)) {
        panels().forEach((panel) => {
          if (months.size) renderMonths(panel, groupId, year, months);
          else panel.parentElement.remove();
        });
      }
      if (active?.groupId !== groupId) return;
      const entries = months.get(active.month);
      if (!entries) {
        showMessage(
          container,
          'There are no longer any releases in this month.'
        );
        return;
      }
      getAlbumDisplay().displayAlbums(
        entries.map(({ album }) => album),
        {
          dateFormat: deps.getCurrentUser()?.dateFormat,
          mainRanks: entries.map(({ mainRank }) => mainRank),
        }
      );
    } catch (error) {
      if (generations.get(groupId) !== generation) return;
      console.error('Failed to load release months:', error);
      panels().forEach((panel) => {
        delete panel.dataset.signature;
        panel.textContent = 'Could not load months. Reopen to retry.';
      });
      if (active?.groupId === groupId)
        showMessage(container, 'Could not load releases.');
    }
  }

  function refreshSections() {
    // Loaded albums take precedence over the server hint after local edits.
    const byGroup = new Map();
    for (const list of Object.values(getLists())) {
      if (!byGroup.has(list.groupId)) byGroup.set(list.groupId, []);
      byGroup.get(list.groupId).push(list);
    }
    const visibility = new Map();
    document.querySelectorAll('[data-release-year]').forEach((parent) => {
      const year = Number(parent.dataset.releaseYear);
      const groupId = parent.closest('.group-section').dataset.groupId;
      if (!visibility.has(groupId)) {
        visibility.set(
          groupId,
          byGroup.get(groupId)?.some((list) => hasReleaseMonth(list, year)) ??
            false
        );
      }
      const visible = visibility.get(groupId);
      const toggle = parent.querySelector('[data-months-year]');
      if (visible && !toggle) appendSection(parent, groupId, year);
      if (!visible && toggle) toggle.parentElement.remove();
    });
    const open = new Map(expanded);
    if (active) open.set(active.groupId, active.year);
    for (const [groupId, year] of open) refresh(groupId, year);
  }

  function appendSection(parent, groupId, year) {
    const li = document.createElement('li');
    li.className = 'no-drag';
    li.innerHTML = `<button type="button" class="release-month-btn sidebar-leaf text-gray-300" data-months-year="${year}">
      <i class="fas fa-fw mr-1.5 text-xs release-month-chevron" aria-hidden="true"></i>
      <span class="sidebar-label">By Month</span>
    </button><div class="sidebar-nested text-sm text-gray-400" data-months-panel="${year}">Loading…</div>`;
    const toggle = li.querySelector('button');
    toggle.onclick = () => {
      if (expanded.has(groupId)) expanded.delete(groupId);
      else expanded.set(groupId, year);
      document
        .querySelectorAll(`[data-months-year="${year}"]`)
        .forEach((button) => {
          setExpanded(button, expanded.has(groupId));
        });
      if (expanded.has(groupId)) refresh(groupId, year);
    };
    setExpanded(toggle, expanded.has(groupId));
    parent.appendChild(li);
  }

  function setExpanded(button, open) {
    button.setAttribute('aria-expanded', String(open));
    button.querySelector('i').classList.toggle('fa-chevron-down', open);
    button.querySelector('i').classList.toggle('fa-chevron-right', !open);
    button.nextElementSibling.hidden = !open;
  }

  stateEvents.subscribe(
    ['library', 'albums', 'lists', 'preference:dateFormat'],
    refreshSections
  );
  onViewportChange(() => {
    if (active) refresh(active.groupId, active.year);
  });

  return {
    refreshSections,
    clearSelection,
    updateActiveState,
    getActive: () => active,
  };
}
