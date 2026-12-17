/**
 * Album search (desktop).
 *
 * Header search box that finds albums across ALL of the current user's lists
 * (backend: GET /api/search/albums) and, on selection, switches to the list
 * containing the match and scrolls/flashes that album into view.
 *
 * This module wires the shared search runner to delegated events and three
 * pieces:
 *   - createResultsPanel   — the body-mounted results dropdown.
 *   - createOptionsPopover — the body-mounted field-options popover.
 *   - createAlbumFlash     — the rebuild-resilient jump-to-album highlight.
 *
 * Input handling is delegated from document (not bound to the input element)
 * so the controller stays independent of the header template. The dropdown and
 * popover are mounted on <body>, keeping search surfaces outside header layout.
 */

import { createResultsPanel } from './album-search-results.js';
import { createOptionsPopover } from './album-search-options.js';
import { createAlbumFlash } from './album-search-flash.js';
import {
  createSearchRunner,
  shouldSwitchToSearchResultList,
} from './album-search-core.js';

export function createAlbumSearch(deps = {}) {
  const doc = deps.doc || (typeof document !== 'undefined' ? document : null);
  const win = deps.win || (typeof window !== 'undefined' ? window : null);
  const storage =
    deps.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  const logger = deps.logger || console;
  const { apiCall, selectList, getCurrentListId, getListData } = deps;

  if (!doc || !win || typeof apiCall !== 'function') {
    return { initialize() {} };
  }

  let repositionScheduled = false;

  const flash = createAlbumFlash({ doc, win, getListData });
  const panel = createResultsPanel({ doc, onSelect: selectResult });
  const options = createOptionsPopover({
    doc,
    storage,
    // Re-query with the new fields when the user returns to results.
    onChange: panel.invalidate,
  });

  const runner = createSearchRunner({
    apiCall,
    getFields: options.getFields,
    onResults: (data, query) => panel.render(data, query),
    onError: () =>
      panel.renderMessage('Search is unavailable right now. Please try again.'),
    onCleared: () => panel.close(),
    logger,
  });

  function getInput() {
    return doc.getElementById('albumSearchInput');
  }

  function toggleClearButton(visible) {
    const clearBtn = doc.getElementById('albumSearchClear');
    if (clearBtn) clearBtn.classList.toggle('hidden', !visible);
  }

  // ---- search execution -----------------------------------------------------

  function onInputChange(value) {
    toggleClearButton(value.length > 0);
    runner.schedule(value);
  }

  function showCurrentQueryResults() {
    const input = getInput();
    const query = (input?.value || '').trim();
    toggleClearButton(query.length > 0);
    if (query.length < runner.minChars) {
      panel.close();
      return;
    }
    if (panel.hasRenderedQuery(query)) panel.open();
    else runner.run(query);
  }

  function clearSearch() {
    const input = getInput();
    if (input) {
      input.value = '';
      input.focus();
    }
    toggleClearButton(false);
    runner.reset();
    panel.close();
  }

  // ---- selecting a result ---------------------------------------------------

  async function selectResult(result) {
    if (!result) return;

    runner.cancel();
    panel.close();
    const input = getInput();
    if (input) input.blur();

    if (
      typeof selectList === 'function' &&
      shouldSwitchToSearchResultList(result, getCurrentListId)
    ) {
      try {
        await selectList(result.listId);
      } catch (error) {
        // The list never switched, so the matched row isn't on screen — don't
        // chase a row that doesn't exist (it could even flash the wrong album
        // if the same album also sits in the still-displayed list).
        logger.warn('Failed to open list from search:', error);
        return;
      }
    }

    flash.flash(result.listId, result.albumId);
  }

  // ---- repositioning on scroll / resize ------------------------------------

  function scheduleReposition() {
    if (repositionScheduled) return;
    if (!panel.isOpen() && !options.isOpen()) return;
    repositionScheduled = true;
    win.requestAnimationFrame(() => {
      repositionScheduled = false;
      if (panel.isOpen()) panel.reposition();
      if (options.isOpen()) options.reposition();
    });
  }

  // ---- global (delegated) event wiring -------------------------------------

  function handleInput(event) {
    if (event.target?.id !== 'albumSearchInput') return;
    onInputChange(event.target.value || '');
  }

  function dismissIfOutside(target) {
    if (
      target?.closest?.('#albumSearchContainer') ||
      panel.contains(target) ||
      options.contains(target)
    )
      return;
    runner.cancel();
    if (panel.isOpen()) panel.close();
    if (options.isOpen()) options.close();
  }

  function handleFocusIn(event) {
    if (
      options.isOpen() &&
      !options.contains(event.target) &&
      event.target?.id !== 'albumSearchOptionsBtn'
    ) {
      options.close();
    }
    if (event.target?.id === 'albumSearchInput') showCurrentQueryResults();
    else dismissIfOutside(event.target);
  }

  function handleKeydown(event) {
    if (
      event.key === 'Escape' &&
      options.isOpen() &&
      (options.contains(event.target) ||
        event.target?.id === 'albumSearchOptionsBtn')
    ) {
      event.preventDefault();
      options.close();
      doc.getElementById('albumSearchOptionsBtn')?.focus();
      return;
    }
    if (event.target?.id !== 'albumSearchInput') return;
    switch (event.key) {
      case 'ArrowDown':
        if (panel.isOpen()) {
          event.preventDefault();
          panel.moveActive(1);
        } else if (runner.getLastQuery()) {
          runner.run(runner.getLastQuery());
        }
        break;
      case 'ArrowUp':
        if (panel.isOpen()) {
          event.preventDefault();
          panel.moveActive(-1);
        }
        break;
      case 'Enter':
        if (panel.isOpen() && panel.count() > 0) {
          event.preventDefault();
          panel.selectActive();
        }
        break;
      case 'Escape':
        runner.cancel();
        if (panel.isOpen()) {
          event.preventDefault();
          panel.close();
        } else if (options.isOpen()) {
          event.preventDefault();
          options.close();
        }
        break;
      default:
        break;
    }
  }

  function handleClick(event) {
    const target = event.target;

    // Results and field options share an anchor. A late response must not
    // reopen results underneath the options.
    if (target.closest('#albumSearchOptionsBtn')) {
      event.preventDefault();
      options.toggle({ focusFirst: event.detail === 0 });
      if (options.isOpen()) {
        runner.cancel();
        panel.close();
      } else {
        showCurrentQueryResults();
      }
      return;
    }

    // Clear the query.
    if (target.closest('#albumSearchClear')) {
      event.preventDefault();
      clearSearch();
      return;
    }

    if (target.closest('#albumSearchToggle')) {
      options.close();
      return;
    }

    if (target.closest('#albumSearchInput')) {
      options.close();
      showCurrentQueryResults();
      return;
    }

    // Select a result row.
    if (panel.handleClick(target)) return;

    dismissIfOutside(target);
  }

  function handleChange(event) {
    options.handleChange(event.target);
  }

  function initialize() {
    doc.addEventListener('input', handleInput);
    doc.addEventListener('focusin', handleFocusIn);
    doc.addEventListener('keydown', handleKeydown);
    doc.addEventListener('click', handleClick, true);
    doc.addEventListener('change', handleChange);
    // Reopening a saved query can render results before the field expands.
    doc
      .getElementById('albumSearchContainer')
      ?.addEventListener?.('transitionend', scheduleReposition);
    win.addEventListener('resize', scheduleReposition);
    // Capture phase so scrolling in any nested container repositions the panel.
    win.addEventListener('scroll', scheduleReposition, true);
  }

  return { initialize };
}
