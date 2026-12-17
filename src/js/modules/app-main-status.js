import { getListYearContext } from './list-menu-shared.js';

function mainStatusError(error) {
  const reason =
    typeof error?.error === 'string' ? error.error : error?.error?.message;
  if (typeof reason === 'string' && reason.trim()) return reason;
  if (error?.yearLocked && error.year) return `Year ${error.year} is locked.`;
  return 'Error updating main status';
}

/**
 * List main-status toggle flow for app composition.
 */
export function createMainStatusToggler(deps = {}) {
  const {
    getListMetadata,
    getSortedGroups,
    showToast,
    apiCall,
    updateListMetadata,
    updateListNav,
    getCurrentListId,
    getListData,
    displayAlbums,
    refreshLockedYearStatus,
    logger = console,
  } = deps;

  function refreshLists(listId, isMain, previousMainListId) {
    updateListMetadata(listId, { isMain });
    if (previousMainListId) {
      updateListMetadata(previousMainListId, { isMain: false });
    }
    updateListNav();

    const activeId = getCurrentListId();
    if (activeId && (activeId === listId || activeId === previousMainListId)) {
      const albums = getListData(activeId);
      if (albums) displayAlbums(albums, { forceFullRebuild: true });
    }
  }

  return async function toggleMainStatus(listId) {
    const meta = getListMetadata(listId);
    if (!meta) return;

    const listName = meta.name || listId;

    const { year, hasYear } = getListYearContext(meta, getSortedGroups?.());
    if (!hasYear) {
      showToast(
        'List must be in a year category to be marked as main',
        'error'
      );
      return;
    }

    const newMainStatus = !meta.isMain;

    let response;
    try {
      response = await apiCall(
        `/api/lists/${encodeURIComponent(listId)}/main`,
        {
          method: 'POST',
          body: JSON.stringify({ isMain: newMainStatus }),
        }
      );
    } catch (error) {
      logger.error('Error toggling main status:', error);
      showToast(mainStatusError(error), 'error');
      if (error?.yearLocked || error?.code === 'YEAR_LOCKED') {
        await refreshLockedYearStatus?.(error.year ?? year);
      }
      return;
    }

    try {
      refreshLists(listId, newMainStatus, response.previousMainListId);
    } catch (error) {
      logger.error('Error refreshing main status:', error);
      showToast(
        'Main status saved. Reload the page to see the change.',
        'warning'
      );
      return;
    }

    const replacement = response.previousMainList
      ? ` (replaced "${response.previousMainList}")`
      : '';
    showToast(
      newMainStatus
        ? `"${listName}" is now your main ${response.year ?? year} list${replacement}`
        : `"${listName}" is no longer marked as main`
    );
  };
}
