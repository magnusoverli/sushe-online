import { isMobileViewport } from '../utils/viewport.js';
/**
 * Refreshes lock status UI for the currently selected list year.
 */

export function createYearLockStatusRefresh(deps = {}) {
  const doc = deps.doc || (typeof document !== 'undefined' ? document : null);
  const win = deps.win || (typeof window !== 'undefined' ? window : null);

  const {
    invalidateLockedYearsCache,
    getListMetadata,
    getCurrentListId,
    isListLocked,
    getSortingModule,
    showYearLockUI,
    clearYearLockUI,
    onLocksChanged = () => {},
  } = deps;

  async function refreshLockedYearStatus(year = null) {
    invalidateLockedYearsCache();
    return applyLockedYearStatus(year);
  }

  async function applyLockedYearStatus(year = null) {
    // Sidebar lock glyphs follow every lock change, whichever list is open.
    onLocksChanged();

    const listId = getCurrentListId();
    const currentMeta = getListMetadata(listId);
    const currentYear = currentMeta?.year;
    const currentIsMain = currentMeta?.isMain || false;
    const targetYear = year ?? currentYear;

    if (
      !currentYear ||
      Number(currentYear) !== Number(targetYear) ||
      !currentIsMain
    ) {
      return;
    }

    const locked = await isListLocked(currentYear, currentIsMain);
    if (getCurrentListId() !== listId) return;

    const container = doc?.getElementById('albumContainer');
    if (!container) return;

    const sorting = getSortingModule();
    if (!sorting) return;

    if (locked) {
      sorting.destroySorting(container);
      showYearLockUI(container, currentYear);
      return;
    }

    const isMobile = isMobileViewport(win);
    sorting.initializeUnifiedSorting(container, isMobile);
    clearYearLockUI(container);
  }

  return {
    refreshLockedYearStatus,
    applyLockedYearStatus,
  };
}
