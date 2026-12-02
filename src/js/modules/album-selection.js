/**
 * Album Row Selection Module (desktop)
 *
 * Lets the user select album rows in the desktop list so the album context
 * menu can act on several albums at once:
 * - click on a row (outside its editable cells) selects that row; clicking the
 *   only selected row again deselects it
 * - Ctrl/Cmd+click toggles a row, Shift+click selects a range from the anchor
 * - Esc, a click on the list background, sidebar or top header, or switching
 *   list clears it
 *
 * Selection is keyed by list item identity rather than DOM index, so it
 * survives incremental updates, progressive rendering and realtime patches.
 * A selected row keeps the row hover look (album-row--selected in app.css).
 *
 * Factory pattern: createAlbumSelection(deps) returns the public API.
 *
 * @module album-selection
 */

import { DESKTOP_ROW_CELL_ACTION_SELECTOR } from './album-display/desktop-layout.js';
import { getListItemKey } from '../utils/album-list-utils.js';
import {
  createEmptySelection,
  getNextSelection,
  pruneSelection,
} from '../utils/row-selection.js';

export const SELECTED_ROW_CLASS = 'album-row--selected';

const LIST_CONTAINER_SELECTOR = '#albumContainer';
const ROW_SELECTOR = `${LIST_CONTAINER_SELECTOR} .album-rows-container:not(.recommendations-rows-container) > .album-row`;

// Clicking in these areas outside a row deselects: the list background
// (including its column header), the sidebar and the top app header.
const CLEARING_AREA_SELECTOR = `${LIST_CONTAINER_SELECTOR}, #sidebar, .app-layout > header`;

// Links keep their native behaviour (including Ctrl/Cmd+click for a new tab).
const LINK_SELECTOR = 'a[href]';

// Parts of a row where a plain click belongs to the part, not the row.
const PLAIN_CLICK_EXCLUDED_SELECTOR = [
  DESKTOP_ROW_CELL_ACTION_SELECTOR,
  '.album-cover',
  'button',
  'input',
  'textarea',
  'select',
  '[contenteditable="true"]',
].join(', ');

const EDITABLE_TARGET_SELECTOR =
  'input, textarea, select, [contenteditable="true"]';
const OPEN_MODAL_SELECTOR = '.modal-overlay:not(.hidden)';

/**
 * Create the album selection module.
 *
 * @param {Object} deps - Injected dependencies
 * @param {Function} deps.getListData - Get album array for a list
 * @param {Function} deps.getCurrentList - Get the selected list ID
 * @param {Function} [deps.isEnabled] - Whether selection applies to the current view
 * @param {Function} [deps.onModifierClick] - Called after a Ctrl/Cmd/Shift click was consumed
 * @param {Document} [deps.doc] - Document to bind to
 * @returns {Object} Public API
 */
export function createAlbumSelection(deps = {}) {
  const {
    getListData,
    getCurrentList,
    isEnabled = () => true,
    onModifierClick = () => {},
    doc = typeof document !== 'undefined' ? document : null,
  } = deps;

  let state = createEmptySelection();
  let ownerListId = null;
  let initialized = false;

  function getCurrentAlbums() {
    return getListData(getCurrentList()) || [];
  }

  /** Selection belongs to one list; switching list starts over. */
  function syncOwner() {
    const listId = getCurrentList();
    if (ownerListId !== listId) {
      ownerListId = listId;
      state = createEmptySelection();
    }
  }

  function getRows() {
    return doc ? Array.from(doc.querySelectorAll(ROW_SELECTOR)) : [];
  }

  function getRowAlbum(row, albums) {
    const index = Number.parseInt(row.dataset.index || '', 10);
    return Number.isNaN(index) ? null : albums[index] || null;
  }

  /**
   * Re-apply the selected look to the rendered rows and drop selected albums
   * that left the list. Call after any render of the album rows.
   */
  function apply() {
    syncOwner();
    const albums = getCurrentAlbums();

    if (!isEnabled()) {
      state = createEmptySelection();
    } else {
      state = pruneSelection(state, new Set(albums.map(getListItemKey)));
    }

    getRows().forEach((row) => {
      const album = getRowAlbum(row, albums);
      const isSelected =
        Boolean(album) && state.selected.has(getListItemKey(album));
      row.classList.toggle(SELECTED_ROW_CLASS, isSelected);
      if (isSelected) {
        row.setAttribute('aria-selected', 'true');
      } else {
        row.removeAttribute('aria-selected');
      }
    });
  }

  /**
   * Selected albums of the current list, in list order.
   * @returns {Object[]} Album objects from the current list data
   */
  function getSelectedAlbums() {
    syncOwner();
    if (state.selected.size === 0) return [];
    return getCurrentAlbums().filter((album) =>
      state.selected.has(getListItemKey(album))
    );
  }

  function clear() {
    if (state.selected.size === 0 && state.anchor === null) return;
    state = createEmptySelection();
    apply();
  }

  /**
   * Right-click target: keep the selection if the album is part of it,
   * otherwise select just that album (like a file manager does).
   *
   * @param {Object} album - Album the context menu was opened on
   * @returns {Object[]} Albums the context menu applies to, in list order
   */
  function selectForContextMenu(album) {
    syncOwner();
    if (!album || !isEnabled()) return album ? [album] : [];

    const key = getListItemKey(album);
    if (!state.selected.has(key)) {
      state = { selected: new Set([key]), anchor: key };
      apply();
    }
    return getSelectedAlbums();
  }

  function handleRowClick(event, row) {
    const target = event.target;
    if (target.closest(LINK_SELECTOR)) return;

    const additive = event.ctrlKey || event.metaKey;
    const range = event.shiftKey;
    const hasModifier = additive || range;
    if (!hasModifier && target.closest(PLAIN_CLICK_EXCLUDED_SELECTOR)) return;

    const albums = getCurrentAlbums();
    const album = getRowAlbum(row, albums);
    if (!album) return;

    syncOwner();
    state = getNextSelection(state, {
      key: getListItemKey(album),
      orderedKeys: albums.map(getListItemKey),
      additive,
      range,
    });
    apply();

    if (hasModifier) {
      // A modifier click is a selection gesture only: keep it from opening the
      // cell editor, track picker or cover preview underneath it.
      event.preventDefault();
      event.stopPropagation();
      onModifierClick();
    }
  }

  function handleClick(event) {
    if (event.button !== 0 || !isEnabled()) return;
    const target = event.target;
    if (!target?.closest) return;

    const row = target.closest(ROW_SELECTOR);
    if (row) {
      handleRowClick(event, row);
      return;
    }

    // A click on the list background, the sidebar or the top header clears
    // the selection. Menus and dialogs are elsewhere, so acting on the
    // selection from them keeps it.
    if (target.closest(CLEARING_AREA_SELECTOR)) clear();
  }

  function handleMouseDown(event) {
    // Shift+click would otherwise extend a text selection across the rows.
    if (
      event.shiftKey &&
      event.button === 0 &&
      isEnabled() &&
      event.target?.closest?.(ROW_SELECTOR) &&
      !event.target.closest(EDITABLE_TARGET_SELECTOR)
    ) {
      event.preventDefault();
    }
  }

  function handleKeyDown(event) {
    if (event.key !== 'Escape' || state.selected.size === 0) return;
    if (event.target?.closest?.(EDITABLE_TARGET_SELECTOR)) return;
    // Esc then belongs to the open dialog, and the selection it acts on.
    if (doc.querySelector(OPEN_MODAL_SELECTOR)) return;
    clear();
  }

  function initialize() {
    if (initialized || !doc?.addEventListener) return;
    initialized = true;
    // Capture phase, so modifier clicks are claimed before the cell handlers.
    doc.addEventListener('click', handleClick, true);
    doc.addEventListener('mousedown', handleMouseDown, true);
    doc.addEventListener('keydown', handleKeyDown);
  }

  function destroy() {
    if (!initialized) return;
    initialized = false;
    doc.removeEventListener('click', handleClick, true);
    doc.removeEventListener('mousedown', handleMouseDown, true);
    doc.removeEventListener('keydown', handleKeyDown);
    state = createEmptySelection();
  }

  return {
    initialize,
    destroy,
    apply,
    clear,
    getSelectedAlbums,
    selectForContextMenu,
  };
}
