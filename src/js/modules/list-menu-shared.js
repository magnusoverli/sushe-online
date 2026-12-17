/**
 * Shared list menu config and action helpers.
 */
import { openListeningRoomShare } from './listening-room-share.js';
import { setYearLockDisabled } from './list-lock-controls.js';
import { createAotyActions } from './aoty-actions.js';

function getMusicServiceText(currentUser = {}) {
  const hasSpotify = !!currentUser.spotifyAuth;
  const hasTidal = !!currentUser.tidalAuth;
  const musicService = currentUser.musicService;

  let musicServiceText = 'Send to Music Service';
  if (musicService === 'spotify' && hasSpotify) {
    musicServiceText = 'Send to Spotify';
  } else if (musicService === 'tidal' && hasTidal) {
    musicServiceText = 'Send to Tidal';
  } else if (hasSpotify && !hasTidal) {
    musicServiceText = 'Send to Spotify';
  } else if (hasTidal && !hasSpotify) {
    musicServiceText = 'Send to Tidal';
  }

  return { hasSpotify, hasTidal, musicServiceText };
}

export function getListYearContext(meta, groups = []) {
  const group = meta.groupId && groups.find(({ _id }) => _id === meta.groupId);
  const year = meta.year || (group?.isYearGroup && group.year);
  return {
    year: Number(year) || null,
    hasYear: !!meta.year || !!group?.isYearGroup,
    isInCollection: !meta.groupId || (!!group && !group.isYearGroup),
  };
}

export function buildListMenuConfig({
  listMeta,
  groups = [],
  currentUser = {},
} = {}) {
  const meta = listMeta || {};
  const { hasSpotify, hasTidal, musicServiceText } =
    getMusicServiceText(currentUser);

  return {
    ...getListYearContext(meta, groups),
    isMain: !!meta.isMain,
    mainToggleText: meta.isMain ? 'Remove Main Status' : 'Set as Main',
    mainIconClass: 'fa-star',
    musicServiceText,
    listeningRoomText: 'Share to Doom Room',
    hasSpotify,
    hasTidal,
  };
}

// The desktop menu reuses one button across lists, even during a lock lookup.
const activeMenus = new WeakMap();

export async function configureListMenuLocks(
  button,
  config,
  getLockedYears,
  writeButtons
) {
  activeMenus.set(button, config);
  button.classList.toggle('hidden', !config.hasYear);
  const setWriteLock = (locked) => {
    for (const control of writeButtons) {
      setYearLockDisabled(control, config.isMain && locked);
    }
  };
  setWriteLock(config.hasYear);
  if (!config.hasYear) return;

  const label = button.querySelector('span');
  label.textContent = config.mainToggleText;
  setYearLockDisabled(button, true);
  let locked = false;
  try {
    if (config.year && getLockedYears) {
      const years = await getLockedYears();
      locked = years.some((year) => Number(year) === config.year);
    }
  } catch (error) {
    // The server still checks the lock if the lookup fails.
    console.error('Error checking main list lock:', error);
  }
  if (activeMenus.get(button) !== config) return;
  setYearLockDisabled(button, locked);
  setWriteLock(locked);
  if (locked) label.textContent = `${config.mainToggleText} (year locked)`;
}

export function createListMenuActions(deps = {}) {
  const {
    getListData,
    getLists,
    getListMetadata,
    getCurrentList,
    selectList,
    apiCall,
    showConfirmation,
    showToast,
    refreshGroupsAndLists,
    updateListNav,
    clearSnapshotFromStorage,
    updatePlaylist,
    downloadListAsJSON,
    downloadListAsPDF,
    downloadListAsCSV,
    openRenameModal,
    toggleMainStatus,
    openShareWindow = openListeningRoomShare,
    logger = console,
  } = deps;

  function renameList(listId) {
    if (!listId) return;
    openRenameModal(listId);
  }

  function toggleMainForList(listId) {
    if (!listId) return;
    toggleMainStatus(listId);
  }

  function downloadList(listId, format) {
    if (!listId) return;
    if (format === 'json') {
      downloadListAsJSON(listId);
      return;
    }
    if (format === 'pdf') {
      downloadListAsPDF(listId);
      return;
    }
    if (format === 'csv') {
      downloadListAsCSV(listId);
    }
  }

  async function sendToMusicService(listId) {
    if (!listId) return;

    try {
      const listData = getListData(listId) || [];
      await updatePlaylist(listId, listData);
    } catch (error) {
      logger.error('Update playlist failed', error);
    }
  }

  async function shareToListeningRoom(listId) {
    if (!listId) return;
    try {
      const share = await apiCall(
        `/api/lists/${encodeURIComponent(listId)}/listening-room-share`,
        { method: 'POST' }
      );
      openShareWindow(share, listId, { apiCall, showConfirmation, showToast });
    } catch {
      showToast("Couldn't share the list. Try again.", 'error');
    }
  }

  /**
   * Confirm, delete, and move the selection somewhere valid.
   *
   * Shared by the desktop context menu and the mobile action sheet, which
   * carried near-identical copies of this. The copies had drifted: only the
   * desktop one cleared the list's localStorage snapshot, and only the desktop
   * one cleared the current-list state when the last list went.
   *
   * @param {string} listId
   * @returns {Promise<boolean>} true when the list was deleted
   */
  async function deleteList(listId) {
    if (!listId) return false;

    const listName = getListMetadata?.(listId)?.name || listId;

    const confirmed = await showConfirmation(
      'Delete List',
      `Are you sure you want to delete the list "${listName}"?`,
      'This action cannot be undone.',
      'Delete'
    );
    if (!confirmed) return false;

    try {
      await apiCall(`/api/lists/${encodeURIComponent(listId)}`, {
        method: 'DELETE',
      });
    } catch (error) {
      logger.error('Delete list failed', error);
      showToast('Error deleting list', 'error');
      return false;
    }

    clearSnapshotFromStorage?.(listId);

    // Read the map here rather than capturing it: setLists() replaces the
    // object on every refresh, so a reference taken once at init time stops
    // tracking state after the first one and goes on answering with the
    // lists that existed at startup.
    const lists = getLists?.() || {};
    delete lists[listId];

    // Move the selection before refreshing: refreshGroupsAndLists() clears a
    // selection it cannot find, which would blank the view on the way to the
    // replacement list.
    if (getCurrentList?.() === listId) {
      const [nextListId] = Object.keys(lists);
      await selectList(nextListId ?? null);
    }

    if (refreshGroupsAndLists) {
      await refreshGroupsAndLists();
    } else {
      updateListNav?.();
    }

    showToast(`List "${listName}" deleted`);
    return true;
  }

  return {
    aoty: createAotyActions({ apiCall, showToast }),
    renameList,
    toggleMainForList,
    downloadList,
    sendToMusicService,
    shareToListeningRoom,
    deleteList,
  };
}
