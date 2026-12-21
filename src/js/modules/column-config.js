/**
 * Column Configuration Module
 *
 * Manages desktop album grid column visibility. Users can show/hide optional
 * columns (Country, Genre 1, Genre 2, Track, Comment, Comment 2) while
 * structural columns (Position, Cover, Album, Artist) remain always visible.
 *
 * Preferences are persisted server-side via the user settings API and applied
 * by dynamically recomputing the CSS grid-template-columns variable.
 *
 * @module column-config
 */

import { apiCall } from './api-client.js';
import { stateEvents, updateUserPreferences } from './state-events.js';
import { createKeyedTaskQueue } from '../utils/keyed-task-queue.js';
import { showToast } from './toast.js';

// ── Column Definitions ──────────────────────────────────────────────────────

/**
 * Ordered definition of all desktop album grid columns.
 * Each entry describes the column's identity, display label, CSS grid width,
 * CSS class used on header/row cells, and whether the user can hide it.
 */
const COLUMN_DEFINITIONS = [
  {
    id: 'position',
    label: '',
    width: '24px',
    cellClass: 'position-cell',
    alwaysVisible: true,
  },
  {
    id: 'cover',
    label: '',
    width: '64px',
    cellClass: 'cover-cell',
    alwaysVisible: true,
  },
  {
    id: 'album',
    label: 'Album',
    width: 'minmax(130px, 0.95fr)',
    cellClass: 'album-cell',
    alwaysVisible: true,
  },
  {
    id: 'artist',
    label: 'Artist',
    width: 'minmax(90px, 0.6fr)',
    cellClass: 'artist-cell',
    alwaysVisible: true,
  },
  {
    id: 'country',
    label: 'Country',
    width: 'minmax(74px, 0.45fr)',
    cellClass: 'country-cell',
    alwaysVisible: false,
  },
  {
    id: 'genre_1',
    label: 'Genre 1',
    width: 'minmax(66px, 0.55fr)',
    cellClass: 'genre-1-cell',
    alwaysVisible: false,
  },
  {
    id: 'genre_2',
    label: 'Genre 2',
    width: 'minmax(66px, 0.55fr)',
    cellClass: 'genre-2-cell',
    alwaysVisible: false,
  },
  {
    id: 'track',
    label: 'Track',
    width: 'minmax(86px, 1fr)',
    cellClass: 'track-cell',
    alwaysVisible: false,
  },
  {
    id: 'comment',
    label: 'Comment',
    width: 'minmax(94px, 0.75fr)',
    cellClass: 'comment-cell',
    alwaysVisible: false,
  },
  {
    id: 'comment_2',
    label: 'Comment 2',
    width: 'minmax(94px, 0.65fr)',
    cellClass: 'comment-2-cell',
    alwaysVisible: false,
  },
];

/** Columns that can be toggled by the user. */
const TOGGLEABLE_COLUMNS = COLUMN_DEFINITIONS.filter((c) => !c.alwaysVisible);

// ── State ───────────────────────────────────────────────────────────────────

/**
 * Current visibility map.
 * Keys are column IDs from TOGGLEABLE_COLUMNS; values are booleans.
 * Missing keys or null prefs = all visible (default).
 * @type {Object|null}
 */
let currentVisibility = null;

// ── Public API ──────────────────────────────────────────────────────────────

/**
 * Initialise from the user's persisted preferences.
 * Should be called once at app startup before the first album render.
 *
 * @param {Object|null} prefs - The columnVisibility object from the current user
 */
function init(prefs) {
  currentVisibility = prefs || null;
  applyGridTemplate();
}

/**
 * Return whether a given column is currently visible.
 *
 * @param {string} columnId - Column ID (e.g. 'country', 'genre_1')
 * @returns {boolean}
 */
function isColumnVisible(columnId) {
  const def = COLUMN_DEFINITIONS.find((c) => c.id === columnId);
  if (!def) return false;
  if (def.alwaysVisible) return true;
  if (!currentVisibility) return true; // null = all visible
  return currentVisibility[columnId] !== false;
}

/**
 * Return ordered array of currently visible column definitions.
 *
 * @returns {Array<Object>}
 */
function getVisibleColumns() {
  return COLUMN_DEFINITIONS.filter((c) => isColumnVisible(c.id));
}

/**
 * Return the full ordered column definitions array.
 *
 * @returns {Array<Object>}
 */
function getAllColumns() {
  return COLUMN_DEFINITIONS;
}

/**
 * Return just the toggleable columns (for the UI dropdown).
 *
 * @returns {Array<Object>}
 */
function getToggleableColumns() {
  return TOGGLEABLE_COLUMNS;
}

/**
 * Compute the CSS grid-template-columns string for currently visible columns.
 *
 * @param {Array<Object>} [visibleCols] - Optional override; defaults to getVisibleColumns()
 * @returns {string} Grid tracks in display order
 */
function computeGridTemplate(visibleCols) {
  const cols = visibleCols || getVisibleColumns();
  return cols.map((c) => c.width).join(' ');
}

/**
 * Apply the current visibility to the CSS custom property so the grid
 * reflects it immediately.
 */
function applyGridTemplate() {
  const template = computeGridTemplate();
  document.documentElement.style.setProperty('--album-grid-columns', template);
}

/**
 * Toggle a single column's visibility, apply immediately, and persist.
 *
 * @param {string} columnId - Column ID to toggle
 * @returns {boolean} The new visibility state of the column
 */
function toggleColumn(columnId, visible = !isColumnVisible(columnId)) {
  const def = COLUMN_DEFINITIONS.find((c) => c.id === columnId);
  if (!def || def.alwaysVisible) return true;

  if (!currentVisibility) {
    currentVisibility = {};
  }

  const newState = visible;
  currentVisibility[columnId] = newState;

  // Clean up: remove keys that are true (visible is default)
  if (newState === true) {
    delete currentVisibility[columnId];
  }

  // If all are now visible, reset to null for clean storage
  const hasHidden = Object.values(currentVisibility).some((v) => v === false);
  if (!hasHidden) {
    currentVisibility = null;
  }

  // Keep the current user (app-state) in sync
  updateUserPreferences({ columnVisibility: currentVisibility });

  applyGridTemplate();
  saveColumnVisibility();

  // Notify listeners that column visibility changed
  window.dispatchEvent(new CustomEvent('columnvisibilitychange'));

  return newState;
}

/**
 * Set visibility for all toggleable columns at once.
 *
 * @param {boolean} visible - true = show all, false = hide all
 */
function setAllColumns(visible) {
  if (visible) {
    currentVisibility = null;
  } else {
    currentVisibility = {};
    for (const col of TOGGLEABLE_COLUMNS) {
      currentVisibility[col.id] = false;
    }
  }

  updateUserPreferences({ columnVisibility: currentVisibility });

  applyGridTemplate();
  saveColumnVisibility();

  // Notify listeners that column visibility changed
  window.dispatchEvent(new CustomEvent('columnvisibilitychange'));
}

/**
 * Return the current visibility preferences object (for settings drawer sync).
 *
 * @returns {Object|null}
 */
function getVisibilityPrefs() {
  return currentVisibility;
}

// ── Persistence ─────────────────────────────────────────────────────────────

/** Debounce timer for save requests. */
let saveTimer = null;
const enqueueSave = createKeyedTaskQueue();
let saveVersion = 0;
let saveStatus = '';
export const getColumnSaveStatus = () => saveStatus;

function publishSaveStatus(value) {
  saveStatus = value;
  stateEvents.publish('columns:save');
}

/**
 * Persist the current column visibility to the server.
 * Debounced to avoid rapid-fire API calls when toggling multiple columns.
 */
function saveColumnVisibility() {
  const version = ++saveVersion;
  publishSaveStatus('Saving…');
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const prefs = currentVisibility ? { ...currentVisibility } : null;
      await enqueueSave('columns', () =>
        apiCall('/settings/update-column-visibility', {
          method: 'POST',
          body: JSON.stringify({ columnVisibility: prefs }),
        })
      );
      if (version === saveVersion) publishSaveStatus('Saved');
    } catch {
      if (version === saveVersion) {
        publishSaveStatus('Unsaved changes');
        showToast(
          'Column preferences could not be saved. Change a column to retry.',
          'error'
        );
      }
    }
  }, 500);
}

if (typeof window !== 'undefined')
  window.addEventListener?.('columnvisibilitychange', () => {
    document
      .querySelectorAll('input[data-column-id], input[data-settings-column-id]')
      .forEach((input) => {
        input.checked = isColumnVisible(
          input.dataset.columnId || input.dataset.settingsColumnId
        );
      });
  });

// ── Exports ─────────────────────────────────────────────────────────────────

export {
  COLUMN_DEFINITIONS,
  TOGGLEABLE_COLUMNS,
  init,
  isColumnVisible,
  getVisibleColumns,
  getAllColumns,
  getToggleableColumns,
  computeGridTemplate,
  applyGridTemplate,
  toggleColumn,
  setAllColumns,
  getVisibilityPrefs,
  saveColumnVisibility,
};
