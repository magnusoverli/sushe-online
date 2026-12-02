/**
 * Album Context Menu Module
 *
 * Handles the album right-click context menu including:
 * - Opening and configuring the menu for one album or a multi-row selection
 * - Edit, remove, play, move, copy, recommend, re-identify actions
 * - Move/copy-to-list submenus with year/list hierarchy
 * - Release selection modal for admin re-identification
 * - Hide all context menus helper
 * - Submenu leave behavior
 *
 * With several rows selected the menu offers only the actions that apply to
 * many albums at once: Move to List, Copy to List and Remove from List.
 *
 * Factory pattern: createAlbumContextMenu(deps) returns public API.
 */

import {
  createAlbumIdentity,
  verifyAlbumAtIndex,
} from '../utils/album-identity.js';
import { isSameListItem } from '../utils/album-list-utils.js';
import { groupListsByYear } from '../utils/list-grouping.js';
import { createContextSubmenuController } from '../utils/context-submenu-controller.js';
import {
  hideAllContextMenus as hideAllMenusBase,
  positionContextMenu,
} from './context-menu.js';
import { createTransferHelpers, formatAlbumCount } from './album-transfer.js';
import { createAlbumSummaryRegenerate } from './album-summary-regenerate.js';
import {
  canManageListItemDisqualification,
  updateListItemDisqualification,
} from './list-item-disqualification.js';
import { escapeHtml } from '../utils/html-utils.js';
import { showCoverImage } from './cover-preview.js';
import { getCurrentUser as getAppCurrentUser } from './app-state.js';

/** Menu options that only make sense for a single album. */
const SINGLE_ALBUM_OPTION_IDS = [
  'editAlbumOption',
  'playAlbumOption',
  'disqualifyAlbumOption',
  'recommendAlbumOption',
  'adminMenuDivider',
  'reidentifyAlbumOption',
  'regenerateSummaryOption',
];

/** Options that change the source list, unavailable while it is locked. */
const SOURCE_WRITE_OPTION_IDS = ['moveAlbumOption', 'removeAlbumOption'];
const LOCKED_OPTION_CLASSES = ['opacity-60', 'cursor-not-allowed'];

/** Element ids of the two-level move/copy target submenus. */
const TRANSFER_MENUS = {
  move: {
    optionId: 'moveAlbumOption',
    yearMenuId: 'albumMoveSubmenu',
    listsMenuId: 'albumMoveListsSubmenu',
  },
  copy: {
    optionId: 'copyAlbumOption',
    yearMenuId: 'albumCopySubmenu',
    listsMenuId: 'albumCopyListsSubmenu',
  },
};

const ALBUM_NOT_FOUND_MESSAGE =
  'Album not found - it may have been moved or removed';

/**
 * Create the album context menu module
 * @param {Object} deps - Injected dependencies
 * @returns {Object} Public API
 */
export function createAlbumContextMenu(deps = {}) {
  const {
    getListData,
    getLists,
    getCurrentListId,
    getCurrentRecommendationsYear,
    getContextAlbum = () => ({ index: null, albumId: null }),
    setContextAlbum,
    getTrackAbortController,
    setTrackAbortController,
    findAlbumByIdentity,
    apiCall,
    showMobileEditForm,
    showMobileEditFormSafe,
    showPlayAlbumSubmenu,
    showConfirmation,
    showToast,
    saveList,
    selectList,
    getRecommendationsModule,
    getLockedYears = async () => [],
    isYearLockedSync = () => false,
    setListData,
    displayAlbums,
    showDisqualificationReasonModal,
    refreshLockedYearStatus = () => {},
    isViewingRecommendations = () => false,
    getCurrentUser = () => getAppCurrentUser() || {},
    selectAlbumsForContextMenu = (album) => [album],
    clearAlbumSelection = () => {},
    createContextSubmenuController:
      makeContextSubmenuController = createContextSubmenuController,
  } = deps;

  const { regenerateSummary } = createAlbumSummaryRegenerate({
    apiCall,
    showToast,
  });

  const getListMetadata = (listId) => getLists()[listId] || null;
  const transferHelpers = createTransferHelpers(
    {
      getCurrentList: getCurrentListId,
      getLists,
      getListData,
      setListData,
      getListMetadata,
      saveList,
      displayAlbums,
      showToast,
      apiCall,
      findAlbumByIdentity,
    },
    {
      showConfirmation,
      showToast,
      findAlbumByIdentity,
      getCurrentList: getCurrentListId,
      getListMetadata,
    }
  );

  // Per-mode hover state of the two-level move/copy submenus.
  const transferMenuState = {
    move: { highlightedYear: null, listsHideTimeout: null },
    copy: { highlightedYear: null, listsHideTimeout: null },
  };
  let albumSubmenuController = null;
  // "Remove" for the current context album; set when the menu initialises.
  // The mobile action sheet reuses it instead of clicking the menu item.
  let removeContextAlbumHandler = null;

  // Albums the open menu acts on when it was opened on a multi-row selection.
  let menuSelection = [];

  function clearListsHideTimeout(mode) {
    const state = transferMenuState[mode];
    if (state.listsHideTimeout) {
      clearTimeout(state.listsHideTimeout);
      state.listsHideTimeout = null;
    }
  }

  function clearYearHighlight(mode) {
    const state = transferMenuState[mode];
    if (!state.highlightedYear) return;
    document
      .getElementById(TRANSFER_MENUS[mode].yearMenuId)
      ?.querySelector(`[data-year="${state.highlightedYear}"]`)
      ?.classList.remove('bg-gray-700', 'text-white');
    state.highlightedYear = null;
  }

  function hideAlbumPlaySubmenu() {
    document.getElementById('playAlbumSubmenu')?.classList.add('hidden');
    document
      .getElementById('playAlbumOption')
      ?.classList.remove('bg-gray-700', 'text-white');
  }

  function hideTransferSubmenus(mode) {
    const ids = TRANSFER_MENUS[mode];
    clearListsHideTimeout(mode);
    document.getElementById(ids.yearMenuId)?.classList.add('hidden');
    document.getElementById(ids.listsMenuId)?.classList.add('hidden');
    document
      .getElementById(ids.optionId)
      ?.classList.remove('bg-gray-700', 'text-white');
    clearYearHighlight(mode);
  }

  const hideMoveSubmenus = () => hideTransferSubmenus('move');
  const hideCopySubmenu = () => hideTransferSubmenus('copy');

  function hideAlbumSubmenus() {
    hideAlbumPlaySubmenu();
    hideMoveSubmenus();
    hideCopySubmenu();
  }

  function clearContextAlbumSelection() {
    setContextAlbum(null, null);
  }

  /** The albums the open menu acts on, when it was opened on a selection. */
  function getMenuBulkAlbums() {
    return menuSelection.length > 1 ? menuSelection : null;
  }

  /** Lock state of the current list (a main list in a locked year). */
  function getSourceLock() {
    const meta = getListMetadata(getCurrentListId());
    const year = meta?.year;
    const locked = Boolean(
      meta?.isMain && year && isYearLockedSync(Number(year))
    );
    return { locked, message: `Main list for ${year} is locked` };
  }

  function getContextAlbumSelection() {
    const context = getContextAlbum();
    return {
      index: context.index ?? null,
      albumId: context.albumId ?? null,
    };
  }

  function initializeAlbumSubmenuController() {
    const contextMenu = document.getElementById('albumContextMenu');
    if (!contextMenu || typeof makeContextSubmenuController !== 'function') {
      return;
    }

    albumSubmenuController?.destroy();

    albumSubmenuController = makeContextSubmenuController({
      contextMenuId: contextMenu,
      branches: [
        {
          triggerId: 'playAlbumOption',
          submenuIds: ['playAlbumSubmenu'],
          onShow: showPlayAlbumSubmenu,
          onHide: hideAlbumPlaySubmenu,
        },
        {
          triggerId: 'moveAlbumOption',
          submenuIds: ['albumMoveSubmenu', 'albumMoveListsSubmenu'],
          relatedMenuIds: ['albumMoveSubmenu', 'albumMoveListsSubmenu'],
          onShow: showMoveToListSubmenu,
          onHide: hideMoveSubmenus,
        },
        {
          triggerId: 'copyAlbumOption',
          submenuIds: ['albumCopySubmenu', 'albumCopyListsSubmenu'],
          relatedMenuIds: ['albumCopySubmenu', 'albumCopyListsSubmenu'],
          onShow: showCopyToListSubmenu,
          onHide: hideCopySubmenu,
        },
      ],
      onHideAll: () => {
        clearYearHighlight('move');
        clearYearHighlight('copy');
      },
    });

    albumSubmenuController.initialize();
  }

  // ========================================================
  // Hide All Context Menus
  // ========================================================

  /**
   * Hide all context menus and perform module-specific cleanup.
   * Delegates to shared hideAllMenusBase() then clears album context state.
   */
  function hideAllContextMenus() {
    hideAllMenusBase();
    if (albumSubmenuController) {
      albumSubmenuController.hideAll();
    } else {
      hideAlbumSubmenus();
    }

    // Module-specific cleanup: clear context album and cancel track fetches
    clearContextAlbumSelection();
    menuSelection = [];

    const trackAbortController = getTrackAbortController();
    if (trackAbortController) {
      trackAbortController.abort();
      setTrackAbortController(null);
    }

    // Only show FAB when a list or recommendations view is active
    if (!getCurrentListId() && !getCurrentRecommendationsYear()) {
      const fab = document.getElementById('addAlbumFAB');
      if (fab) fab.style.display = 'none';
    }
  }

  // ========================================================
  // Open / Configure Album Context Menu
  // ========================================================

  function toggleOption(id, visible) {
    document.getElementById(id)?.classList.toggle('hidden', !visible);
  }

  function configureSingleAlbumOptions(album, listMeta) {
    const isAdmin = getCurrentUser()?.role === 'admin';
    const viewingRecommendations = isViewingRecommendations();

    toggleOption('editAlbumOption', true);
    toggleOption('playAlbumOption', true);
    toggleOption('adminMenuDivider', isAdmin);
    toggleOption('reidentifyAlbumOption', isAdmin);
    toggleOption('regenerateSummaryOption', isAdmin);

    toggleOption(
      'disqualifyAlbumOption',
      !viewingRecommendations &&
        canManageListItemDisqualification(
          listMeta,
          getCurrentUser() || {},
          isYearLockedSync
        )
    );
    const disqualificationText = document.getElementById('disqualifyAlbumText');
    if (disqualificationText) {
      disqualificationText.textContent = album.is_disqualified
        ? 'Restore ranking eligibility'
        : 'Disqualify from ranking';
    }

    // Recommending needs a year-based list (and not the recommendations view)
    const isYearBased =
      listMeta && listMeta.year !== null && listMeta.year !== undefined;
    toggleOption(
      'recommendAlbumOption',
      isYearBased && !viewingRecommendations
    );
  }

  function configureSourceLock() {
    const { locked, message } = getSourceLock();
    SOURCE_WRITE_OPTION_IDS.forEach((id) => {
      const option = document.getElementById(id);
      if (!option) return;
      LOCKED_OPTION_CLASSES.forEach((cls) =>
        option.classList.toggle(cls, locked)
      );
      if (locked) {
        option.setAttribute('aria-disabled', 'true');
        option.title = message;
      } else {
        option.removeAttribute('aria-disabled');
        option.removeAttribute('title');
      }
    });
  }

  /**
   * Show only the options that apply to how many albums the menu acts on.
   * @param {Object} album - Album the menu was opened on
   * @param {number} selectedCount - Number of albums the menu acts on
   */
  function configureAlbumContextMenu(album, selectedCount) {
    const isBulk = selectedCount > 1;
    const header = document.getElementById('albumContextMenuHeader');
    if (header) {
      header.textContent = isBulk
        ? `${formatAlbumCount(selectedCount)} selected`
        : '';
      header.classList.toggle('hidden', !isBulk);
    }

    if (isBulk) {
      SINGLE_ALBUM_OPTION_IDS.forEach((id) => toggleOption(id, false));
    } else {
      configureSingleAlbumOptions(album, getListMetadata(getCurrentListId()));
    }
    configureSourceLock();
  }

  /**
   * Open the album context menu for a right-clicked row.
   *
   * If the row is part of a multi-row selection the menu acts on the whole
   * selection; otherwise the row becomes the selection and the menu acts on
   * that one album, as before.
   *
   * @param {Object} options
   * @param {Object} options.album - Album of the right-clicked row
   * @param {number} options.index - Its index in the current list
   * @param {number} options.x - Pointer X
   * @param {number} options.y - Pointer Y
   */
  function showAlbumContextMenu({ album, index, x, y }) {
    const contextMenu = document.getElementById('albumContextMenu');
    if (!contextMenu || !album) return;

    const selectedAlbums = selectAlbumsForContextMenu(album);
    menuSelection = selectedAlbums.length > 1 ? selectedAlbums : [];
    setContextAlbum(index, createAlbumIdentity(album));

    configureAlbumContextMenu(album, Math.max(selectedAlbums.length, 1));
    positionContextMenu(contextMenu, x, y);
  }

  // ========================================================
  // Remove from List
  // ========================================================

  /**
   * Remove albums from a list in one save.
   * @param {string} ownerListId - List to remove from
   * @param {Object[]} albums - Albums to remove
   * @returns {Promise<boolean>} Whether anything was removed
   */
  async function removeAlbumsFromList(ownerListId, albums) {
    const isBulk = albums.length > 1;
    try {
      const albumsToModify = getListData(ownerListId);
      if (!albumsToModify) {
        showToast('Error: List data not found', 'error');
        return false;
      }
      const nextAlbums = albumsToModify.filter(
        (item) => !albums.some((album) => isSameListItem(item, album))
      );
      const removedCount = albumsToModify.length - nextAlbums.length;
      if (removedCount === 0) {
        showToast(
          isBulk
            ? 'Albums have already been removed'
            : 'Album has already been removed',
          'info'
        );
        return false;
      }

      await saveList(ownerListId, nextAlbums);

      if (getCurrentListId() === ownerListId)
        displayAlbums(getListData(ownerListId));

      showToast(
        isBulk
          ? `Removed ${formatAlbumCount(removedCount)} from the list`
          : `Removed "${albums[0].album}" from the list`
      );
      return true;
    } catch (error) {
      console.error('Error removing album:', error);
      showToast(
        isBulk ? 'Error removing albums' : 'Error removing album',
        'error'
      );

      // Refetch this list without resetting the startup-owned list state.
      if (getCurrentListId() === ownerListId)
        await selectList(ownerListId, { forceRefresh: true });
      return false;
    }
  }

  function confirmRemoveAlbums(albums) {
    const ownerListId = getCurrentListId();
    if (albums.length > 1) {
      showConfirmation(
        'Remove Albums',
        `Remove ${formatAlbumCount(albums.length)}?`,
        'This will remove the selected albums from this list.',
        'Remove',
        async () => {
          if (await removeAlbumsFromList(ownerListId, albums)) {
            clearAlbumSelection();
          }
        }
      );
      return;
    }

    const [album] = albums;
    showConfirmation(
      'Remove Album',
      `Remove "${album.album}" by ${album.artist}?`,
      'This will remove the album from this list.',
      'Remove',
      async () => {
        await removeAlbumsFromList(ownerListId, [album]);
        clearContextAlbumSelection();
      }
    );
  }

  // ========================================================
  // Initialize Album Context Menu
  // ========================================================

  /**
   * Initialize the album context menu with all its action handlers
   */
  function initializeAlbumContextMenu() {
    const contextMenu = document.getElementById('albumContextMenu');
    const removeOption = document.getElementById('removeAlbumOption');
    const editOption = document.getElementById('editAlbumOption');

    if (!contextMenu || !removeOption || !editOption) return;

    initializeAlbumSubmenuController();

    const disqualificationOption = document.getElementById(
      'disqualifyAlbumOption'
    );
    if (disqualificationOption) {
      disqualificationOption.onclick = async () => {
        contextMenu.classList.add('hidden');
        const albums = getListData(getCurrentListId());
        const context = getContextAlbumSelection();
        const verified = verifyAlbumAtIndex(
          albums,
          context.index,
          context.albumId,
          findAlbumByIdentity
        );
        clearContextAlbumSelection();
        if (!verified?.album) {
          showToast(
            'Album not found - it may have been moved or removed',
            'error'
          );
          return;
        }

        await updateListItemDisqualification(
          {
            apiCall,
            getListData,
            setListData,
            displayAlbums,
            showDisqualificationReasonModal,
            showToast,
            refreshLockedYearStatus,
          },
          { listId: getCurrentListId(), album: verified.album }
        );
      };
    }

    // Handle edit option click
    editOption.onclick = () => {
      contextMenu.classList.add('hidden');
      const context = getContextAlbumSelection();

      if (context.index === null) return;

      // Verify the album is still at the expected index, fallback to identity search
      const albumsForEdit = getListData(getCurrentListId());
      const result = verifyAlbumAtIndex(
        albumsForEdit,
        context.index,
        context.albumId,
        findAlbumByIdentity
      );
      if (result) {
        showMobileEditForm(result.index);
      } else if (context.albumId) {
        showMobileEditFormSafe(context.albumId);
      } else {
        showToast(
          'Album not found - it may have been moved or removed',
          'error'
        );
      }
    };

    // Handle remove option click
    removeContextAlbumHandler = async () => {
      contextMenu.classList.add('hidden');

      const sourceLock = getSourceLock();
      if (sourceLock.locked) {
        showToast(sourceLock.message, 'error');
        return;
      }

      const bulkAlbums = getMenuBulkAlbums();
      if (bulkAlbums) {
        confirmRemoveAlbums(bulkAlbums);
        return;
      }

      const context = getContextAlbumSelection();
      if (context.index === null) return;

      // Verify the album is still at the expected index, fallback to identity search
      const verified = verifyAlbumAtIndex(
        getListData(getCurrentListId()),
        context.index,
        context.albumId,
        findAlbumByIdentity
      );
      if (!verified) {
        showToast(ALBUM_NOT_FOUND_MESSAGE, 'error');
        return;
      }
      confirmRemoveAlbums([verified.album]);
    };
    removeOption.onclick = removeContextAlbumHandler;

    // Handle recommend option click
    const recommendOption = document.getElementById('recommendAlbumOption');
    if (recommendOption) {
      recommendOption.onclick = async () => {
        contextMenu.classList.add('hidden');

        // Get the album from the currently selected context
        const albumsData = getListData(getCurrentListId());
        const context = getContextAlbumSelection();
        const verified = verifyAlbumAtIndex(
          albumsData,
          context.index,
          context.albumId,
          findAlbumByIdentity
        );
        const album = verified?.album;

        if (!album || !album.artist || !album.album) {
          showToast('Could not find album data', 'error');
          clearContextAlbumSelection();
          return;
        }

        // Get the year from the current list metadata
        const listMeta = getLists()[getCurrentListId()];
        const year = listMeta?.year;

        if (!year) {
          showToast('Cannot recommend from a list without a year', 'error');
          clearContextAlbumSelection();
          return;
        }

        await getRecommendationsModule().recommendAlbum(album, year);

        clearContextAlbumSelection();
      };
    }

    // Handle re-identify album option (admin only)
    const reidentifyOption = document.getElementById('reidentifyAlbumOption');

    if (reidentifyOption) {
      reidentifyOption.onclick = async () => {
        contextMenu.classList.add('hidden');

        // Get the album from the currently selected context
        const albumsData = getListData(getCurrentListId());
        const context = getContextAlbumSelection();
        const verified = verifyAlbumAtIndex(
          albumsData,
          context.index,
          context.albumId,
          findAlbumByIdentity
        );
        const album = verified?.album;

        if (!album || !album.artist || !album.album) {
          showToast('Could not find album data', 'error');
          clearContextAlbumSelection();
          return;
        }

        // Show release selection modal
        showReleaseSelectionModal(album);

        clearContextAlbumSelection();
      };
    }

    // Handle regenerate summary option (admin only)
    const regenerateOption = document.getElementById('regenerateSummaryOption');

    if (regenerateOption) {
      regenerateOption.onclick = async () => {
        contextMenu.classList.add('hidden');

        const albumsData = getListData(getCurrentListId());
        const context = getContextAlbumSelection();
        const verified = verifyAlbumAtIndex(
          albumsData,
          context.index,
          context.albumId,
          findAlbumByIdentity
        );
        const album = verified?.album;

        // Cleared before awaiting: the menu is already closed, and holding the
        // selection across a request that can run for tens of seconds would
        // pin it to an album the admin may have navigated away from.
        clearContextAlbumSelection();

        if (!album || !album.artist || !album.album) {
          showToast('Could not find album data', 'error');
          return;
        }

        // The summary rendered on the row updates itself: storing one
        // broadcasts album:summary-updated, which the realtime sync applies
        // in place. No list reload needed here.
        await regenerateSummary(album);
      };
    }
  }

  // ========================================================
  // Release Selection Modal (Admin Re-identify)
  // ========================================================

  /**
   * Show release selection modal for admin re-identification
   */
  async function showReleaseSelectionModal(album) {
    const modal = document.getElementById('releaseSelectionModal');
    const subtitle = document.getElementById('releaseSelectionSubtitle');
    const loading = document.getElementById('releaseSelectionLoading');
    const candidatesContainer = document.getElementById(
      'releaseSelectionCandidates'
    );
    const errorContainer = document.getElementById('releaseSelectionError');
    const confirmBtn = document.getElementById('releaseSelectionConfirmBtn');
    const cancelBtn = document.getElementById('releaseSelectionCancelBtn');

    if (!modal) return;

    // Reset state
    subtitle.textContent = `${album.album} by ${album.artist}`;
    loading.classList.remove('hidden');
    candidatesContainer.classList.add('hidden');
    candidatesContainer.innerHTML = '';
    errorContainer.classList.add('hidden');
    confirmBtn.disabled = true;

    let selectedReleaseId = null;
    let cleanup = null;

    // Show modal
    modal.classList.remove('hidden');

    // Setup event handlers
    const handleCancel = () => {
      modal.classList.add('hidden');
      if (cleanup) cleanup();
    };

    const handleBackdropClick = (e) => {
      if (e.target === modal) handleCancel();
    };

    const handleEscKey = (e) => {
      if (e.key === 'Escape') handleCancel();
    };

    const handleConfirm = async () => {
      if (!selectedReleaseId) return;

      confirmBtn.disabled = true;
      confirmBtn.innerHTML =
        '<i class="fas fa-spinner fa-spin mr-2"></i>Applying...';

      try {
        const data = await apiCall('/api/admin/album/reidentify', {
          method: 'POST',
          body: JSON.stringify({
            artist: album.artist,
            album: album.album,
            currentAlbumId: album.album_id,
            newAlbumId: selectedReleaseId,
          }),
        });

        modal.classList.add('hidden');
        if (cleanup) cleanup();

        if (data.changed) {
          showToast(`Updated with ${data.trackCount} tracks`, 'success');
          // Refetch the selected list to get updated track data.
          await selectList(getCurrentListId(), { forceRefresh: true });
        } else {
          showToast(data.message || 'No changes made');
        }
      } catch (error) {
        console.error('Error applying re-identification:', error);
        showToast(`Error: ${error.message}`, 'error');
        confirmBtn.disabled = false;
        confirmBtn.textContent = 'Apply Selection';
      }
    };

    cleanup = () => {
      cancelBtn.removeEventListener('click', handleCancel);
      confirmBtn.removeEventListener('click', handleConfirm);
      modal.removeEventListener('click', handleBackdropClick);
      document.removeEventListener('keydown', handleEscKey);
    };

    cancelBtn.addEventListener('click', handleCancel);
    confirmBtn.addEventListener('click', handleConfirm);
    modal.addEventListener('click', handleBackdropClick);
    document.addEventListener('keydown', handleEscKey);

    // Fetch candidates
    try {
      const data = await apiCall('/api/admin/album/reidentify/search', {
        method: 'POST',
        body: JSON.stringify({
          artist: album.artist,
          album: album.album,
          currentAlbumId: album.album_id,
        }),
      });

      loading.classList.add('hidden');

      if (!data.candidates || data.candidates.length === 0) {
        errorContainer.querySelector('p').textContent =
          'No matching releases found on MusicBrainz';
        errorContainer.classList.remove('hidden');
        return;
      }

      // Render candidates
      candidatesContainer.innerHTML = data.candidates
        .map(
          (candidate) => `
      <label class="release-candidate flex items-center gap-4 p-3 bg-gray-800 rounded-lg cursor-pointer hover:bg-gray-700 border-2 ${candidate.isCurrent ? 'border-yellow-500' : 'border-transparent'} transition-colors">
        <input type="radio" name="releaseCandidate" value="${escapeHtml(candidate.id)}" class="hidden" ${candidate.isCurrent ? 'checked' : ''}>
        <div data-candidate-cover class="flex-shrink-0 w-16 h-16 bg-gray-700 rounded overflow-hidden">
          <div class="w-full h-full flex items-center justify-center text-gray-500"><i class="fas fa-compact-disc text-2xl"></i></div>
        </div>
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2">
            <span class="font-medium text-white truncate">${escapeHtml(candidate.title)}</span>
            ${candidate.isCurrent ? '<span class="text-xs bg-yellow-500 text-black px-1.5 py-0.5 rounded">Current</span>' : ''}
          </div>
          <div class="text-sm text-gray-400 truncate">${escapeHtml(candidate.artist)}</div>
          <div class="flex items-center gap-3 mt-1 text-xs text-gray-500">
            <span class="inline-flex items-center gap-1">
              <i class="fas fa-tag"></i>${escapeHtml(candidate.type)}${candidate.secondaryTypes?.length ? ' + ' + escapeHtml(candidate.secondaryTypes.join(', ')) : ''}
            </span>
            ${candidate.trackCount ? `<span class="inline-flex items-center gap-1"><i class="fas fa-music"></i>${escapeHtml(candidate.trackCount)} tracks</span>` : ''}
            ${candidate.releaseDate ? `<span class="inline-flex items-center gap-1"><i class="fas fa-calendar"></i>${escapeHtml(candidate.releaseDate)}</span>` : ''}
          </div>
        </div>
        <div class="flex-shrink-0 w-6 h-6 rounded-full border-2 border-gray-600 flex items-center justify-center release-radio">
          <div class="w-3 h-3 rounded-full bg-yellow-500 hidden"></div>
        </div>
      </label>
    `
        )
        .join('');

      candidatesContainer
        .querySelectorAll('[data-candidate-cover]')
        .forEach((cover, index) => {
          showCoverImage(
            cover,
            data.candidates[index].coverUrl,
            '',
            'w-full h-full object-cover',
            true
          );
        });
      candidatesContainer.classList.remove('hidden');

      // Handle selection
      const radioInputs = candidatesContainer.querySelectorAll(
        'input[name="releaseCandidate"]'
      );
      const updateSelection = () => {
        radioInputs.forEach((input) => {
          const label = input.closest('label');
          const radioIndicator = label.querySelector('.release-radio div');
          if (input.checked) {
            label.classList.add('border-yellow-500');
            radioIndicator.classList.remove('hidden');
            selectedReleaseId = input.value;
          } else {
            label.classList.remove('border-yellow-500');
            radioIndicator.classList.add('hidden');
          }
        });
        confirmBtn.disabled = !selectedReleaseId;
        confirmBtn.textContent = 'Apply Selection';
      };

      radioInputs.forEach((input) => {
        input.addEventListener('change', updateSelection);
      });

      // Initialize with current selection
      const currentlySelected = candidatesContainer.querySelector(
        'input[name="releaseCandidate"]:checked'
      );
      if (currentlySelected) {
        selectedReleaseId = currentlySelected.value;
        updateSelection();
      }
    } catch (error) {
      console.error('Error fetching release candidates:', error);
      loading.classList.add('hidden');
      errorContainer.querySelector('p').textContent = error.message;
      errorContainer.classList.remove('hidden');
    }
  }

  // ========================================================
  // Move to List Submenus
  // ========================================================

  /**
   * Group lists by year for the move submenu (only lists with years, excluding current list)
   */
  function groupListsForMove() {
    return groupListsByYear(getLists(), {
      excludeListId: getCurrentListId(),
    });
  }

  function renderTargetLists(yearLists, yearLocked) {
    return yearLists
      .map((listId) => {
        const meta = getLists()[listId];
        const name = escapeHtml(meta?.name || listId);
        const id = escapeHtml(listId);
        if (yearLocked && meta?.isMain === true) {
          return `
      <button class="flex items-center justify-between w-full text-left px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-white transition-colors whitespace-nowrap opacity-60 cursor-not-allowed" data-target-list="${id}" data-locked="true">
        <span><span class="mr-2">&bull;</span>${name}</span>
        <i class="fas fa-lock text-xs text-yellow-500/70 ml-3" aria-label="Locked"></i>
      </button>`;
        }
        return `
      <button class="block text-left px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-white transition-colors whitespace-nowrap w-full" data-target-list="${id}">
        <span class="mr-2">&bull;</span>${name}
      </button>`;
      })
      .join('');
  }

  function renderYearOptions(sortedYears) {
    return sortedYears
      .map(
        (year) => `
        <button class="flex items-center justify-between w-full text-left px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-white transition-colors whitespace-nowrap" data-year="${escapeHtml(year)}">
          <span>${escapeHtml(year)}</span>
          <i class="fas fa-chevron-right text-xs ml-3 text-gray-500"></i>
        </button>
      `
      )
      .join('');
  }

  function renderSubmenuNotice(text, icon = '') {
    const iconHtml = icon
      ? `<i class="fas ${icon} text-xs text-yellow-500/70 mr-2" aria-hidden="true"></i>`
      : '';
    return `<div class="px-4 py-2 text-sm text-gray-500 whitespace-nowrap">${iconHtml}${escapeHtml(text)}</div>`;
  }

  /**
   * Hand the chosen target list to the confirmation flow: for the whole
   * selection when the menu was opened on one, otherwise for the context album.
   */
  function startTransfer(mode, targetListId) {
    const bulkAlbums = getMenuBulkAlbums();
    if (bulkAlbums) {
      transferHelpers.showBulkTransferConfirmation(
        mode,
        bulkAlbums,
        targetListId,
        { onSuccess: clearAlbumSelection }
      );
      return;
    }
    transferHelpers.showTransferConfirmation(
      mode,
      getContextAlbumSelection().albumId,
      targetListId
    );
  }

  /**
   * Show the year submenu of the move or copy option.
   * @param {'move'|'copy'} mode - Which transfer submenu
   */
  async function showTransferSubmenu(mode) {
    const ids = TRANSFER_MENUS[mode];
    const submenu = document.getElementById(ids.yearMenuId);
    const listsSubmenu = document.getElementById(ids.listsMenuId);
    const option = document.getElementById(ids.optionId);

    if (!submenu || !option) return;

    clearListsHideTimeout(mode);
    listsSubmenu?.classList.add('hidden');
    clearYearHighlight(mode);

    // Highlight the parent menu item
    option.classList.add('bg-gray-700', 'text-white');

    // Warm locked-years cache so we can dim locked entries (cached for 30s)
    await getLockedYears();

    const sourceLock = getSourceLock();
    const { listsByYear, sortedYears } = groupListsForMove();

    if (mode === 'move' && sourceLock.locked) {
      submenu.innerHTML = renderSubmenuNotice(sourceLock.message, 'fa-lock');
    } else if (sortedYears.length === 0) {
      submenu.innerHTML = renderSubmenuNotice('No other lists available');
    } else {
      submenu.innerHTML = renderYearOptions(sortedYears);
      attachYearHoverHandlers(mode, submenu, listsByYear);
    }

    // Position submenu next to the option
    const optionRect = option.getBoundingClientRect();
    const menuRect = document
      .getElementById('albumContextMenu')
      .getBoundingClientRect();

    submenu.style.left = `${menuRect.right}px`;
    submenu.style.top = `${optionRect.top}px`;
    submenu.classList.remove('hidden');
  }

  function attachYearHoverHandlers(mode, submenu, listsByYear) {
    const state = transferMenuState[mode];
    submenu.querySelectorAll('[data-year]').forEach((btn) => {
      btn.addEventListener('mouseenter', () => {
        clearListsHideTimeout(mode);
        showTransferYearSubmenu(mode, btn.dataset.year, btn, listsByYear);
      });

      btn.addEventListener('mouseleave', (e) => {
        const listsMenu = document.getElementById(
          TRANSFER_MENUS[mode].listsMenuId
        );
        const toListsSubmenu =
          listsMenu &&
          (e.relatedTarget === listsMenu ||
            listsMenu.contains(e.relatedTarget));

        if (!toListsSubmenu) {
          state.listsHideTimeout = setTimeout(() => {
            listsMenu?.classList.add('hidden');
            btn.classList.remove('bg-gray-700', 'text-white');
            state.highlightedYear = null;
          }, 100);
        }
      });
    });
  }

  /**
   * Show the lists of one year in the move or copy submenu.
   * @param {'move'|'copy'} mode - Which transfer submenu
   * @param {string} year - Year whose lists to show
   * @param {HTMLElement} yearButton - The hovered year option
   * @param {Object} listsByYear - Target list ids grouped by year
   */
  function showTransferYearSubmenu(mode, year, yearButton, listsByYear) {
    const ids = TRANSFER_MENUS[mode];
    const state = transferMenuState[mode];
    const listsSubmenu = document.getElementById(ids.listsMenuId);
    const yearSubmenu = document.getElementById(ids.yearMenuId);
    const option = document.getElementById(ids.optionId);

    if (!listsSubmenu || !yearSubmenu) return;

    // Remove highlight from previously highlighted year
    if (state.highlightedYear && state.highlightedYear !== year) {
      yearSubmenu
        .querySelector(`[data-year="${state.highlightedYear}"]`)
        ?.classList.remove('bg-gray-700', 'text-white');
    }

    // Highlight the current year button
    yearButton.classList.add('bg-gray-700', 'text-white');
    state.highlightedYear = year;

    const yearLists = listsByYear[year] || [];
    if (yearLists.length === 0) {
      listsSubmenu.classList.add('hidden');
      return;
    }

    listsSubmenu.innerHTML = renderTargetLists(
      yearLists,
      isYearLockedSync(Number(year))
    );

    listsSubmenu.querySelectorAll('[data-target-list]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();

        // Hide all menus and remove highlights
        document.getElementById('albumContextMenu')?.classList.add('hidden');
        yearSubmenu.classList.add('hidden');
        listsSubmenu.classList.add('hidden');
        option?.classList.remove('bg-gray-700', 'text-white');

        if (btn.dataset.locked === 'true') {
          showToast(`Main list for ${year} is locked`, 'error');
          return;
        }

        startTransfer(mode, btn.dataset.targetList);
      });
    });

    // Handle mouse leaving the lists submenu
    listsSubmenu.onmouseenter = () => {
      clearListsHideTimeout(mode);
    };

    listsSubmenu.onmouseleave = (e) => {
      const toYearSubmenu =
        e.relatedTarget === yearSubmenu ||
        yearSubmenu.contains(e.relatedTarget);

      if (!toYearSubmenu) {
        state.listsHideTimeout = setTimeout(() => {
          listsSubmenu.classList.add('hidden');
          clearYearHighlight(mode);
        }, 100);
      }
    };

    // Position lists submenu next to the year button
    const yearRect = yearButton.getBoundingClientRect();
    const yearSubmenuRect = yearSubmenu.getBoundingClientRect();

    listsSubmenu.style.left = `${yearSubmenuRect.right}px`;
    listsSubmenu.style.top = `${yearRect.top}px`;
    listsSubmenu.classList.remove('hidden');
  }

  const showMoveToListSubmenu = () => showTransferSubmenu('move');
  const showCopyToListSubmenu = () => showTransferSubmenu('copy');
  const showMoveToListYearSubmenu = (year, yearButton, listsByYear) =>
    showTransferYearSubmenu('move', year, yearButton, listsByYear);
  const showCopyToListYearSubmenu = (year, yearButton, listsByYear) =>
    showTransferYearSubmenu('copy', year, yearButton, listsByYear);

  // ========================================================
  // Submenu Leave Behavior
  // ========================================================

  /**
   * Hide submenus when mouse leaves the context menu area
   */
  function hideSubmenuOnLeave() {
    initializeAlbumSubmenuController();
  }

  // Public API
  return {
    hideAllContextMenus,
    initializeAlbumContextMenu,
    removeContextAlbum: () => removeContextAlbumHandler?.(),
    showAlbumContextMenu,
    showReleaseSelectionModal,
    groupListsForMove,
    showMoveToListSubmenu,
    showMoveToListYearSubmenu,
    showCopyToListSubmenu,
    showCopyToListYearSubmenu,
    hideSubmenuOnLeave,
  };
}
