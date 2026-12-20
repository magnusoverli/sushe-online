/**
 * Album Transfer Module
 *
 * Shared logic for moving and copying albums between lists.
 * Provides transferAlbumsToList (core, one or many albums), transferAlbumToList
 * (single album by index/identity) and createTransferHelpers (convenience
 * factory adding the confirmation dialogs).
 *
 * Used by album-context-menu.js (desktop) and mobile-ui.js.
 *
 * @module album-transfer
 */

import { isSameListItem } from '../utils/album-list-utils.js';
import { createAlbumIdentity } from '../utils/album-identity.js';
import { isMainListLocked } from './list-lock-controls.js';
import { requestTransfer } from './list-transfer-request.js';

const TRANSFER_COPY = {
  move: { verb: 'Move', past: 'Moved' },
  copy: { verb: 'Copy', past: 'Copied' },
};

/**
 * Plural-aware album count, e.g. "1 album" / "3 albums".
 * @param {number} count - Number of albums
 * @returns {string} Count with noun
 */
export function formatAlbumCount(count) {
  return `${count} album${count === 1 ? '' : 's'}`;
}

// List names can repeat across years, including the main list.
export function transferListLabel(meta) {
  const name = meta?.name || 'Unknown';
  if (!meta?.year) return name;
  return name + ' (' + meta.year + (meta.isMain ? ', main' : '') + ')';
}

function describeOutcome(mode, transferred, skippedCount, targetListName) {
  const subject =
    transferred.length === 1
      ? `"${transferred[0].album}"`
      : formatAlbumCount(transferred.length);
  const skippedNote =
    skippedCount > 0
      ? ` (${formatAlbumCount(skippedCount)} already in "${targetListName}" ${skippedCount === 1 ? 'was' : 'were'} skipped)`
      : '';
  return `${TRANSFER_COPY[mode].past} ${subject} to "${targetListName}"${skippedNote}`;
}

/**
 * Validate the source (current) and target lists of a transfer.
 * @returns {{ sourceListId: string, sourceAlbums: Object[] }}
 */
function resolveTransferLists(deps, targetListId) {
  const { getCurrentList, getLists, getListData } = deps;
  const sourceListId = getCurrentList();
  const lists = getLists();

  if (
    !sourceListId ||
    !lists[sourceListId] ||
    !targetListId ||
    !lists[targetListId]
  ) {
    throw new Error('Invalid source or target list');
  }
  if (sourceListId === targetListId)
    throw new Error('Choose a different destination list');

  const sourceAlbums = getListData(sourceListId);
  if (!sourceAlbums) throw new Error('Source list data not loaded');
  return { sourceListId, sourceAlbums };
}

/**
 * Transfer (move or copy) albums from the current list to a target list.
 *
 * Only the server decides which items were inserted, under both list locks.
 */
export async function transferAlbumsToList(deps, options) {
  const { getListMetadata, showToast } = deps;
  const { targetListId, mode } = options;

  const { sourceListId, sourceAlbums } = resolveTransferLists(
    deps,
    targetListId
  );

  // Callers may hold albums from an older render; act on the live entries.
  const albums = (options.albums || []).map((album) =>
    sourceAlbums.find((candidate) => isSameListItem(candidate, album))
  );
  if (albums.length === 0 || albums.some((album) => !album))
    throw new Error('Album not found');

  const destination = getListMetadata(targetListId);
  // A year may lock while the confirmation is open. The server also checks
  // inside the transfer transaction, including when this cache is stale.
  if (
    deps.isYearLockedSync &&
    isMainListLocked(destination, deps.isYearLockedSync)
  ) {
    throw Object.assign(
      new Error('Main list for ' + destination.year + ' is locked'),
      { code: 'YEAR_LOCKED' }
    );
  }
  const targetListName = transferListLabel(destination);
  const { transferred, skipped } = await requestTransfer(deps, {
    albums,
    sourceListId,
    targetListId,
    mode,
  });
  if (!transferred.length) {
    showToast(
      albums.length === 1
        ? `"${albums[0].album}" already exists in "${targetListName}"`
        : `All ${formatAlbumCount(albums.length)} already exist in "${targetListName}"`,
      'error'
    );
  } else
    showToast(
      describeOutcome(mode, transferred, skipped.length, targetListName)
    );
  return { transferred, skipped };
}

/**
 * Transfer (move or copy) a single album from the current list to a target list.
 *
 * @param {Object} deps - Same dependencies as transferAlbumsToList, plus
 *   findAlbumByIdentity (identity string -> { album, index } | null)
 * @param {Object} options - Transfer options
 * @param {number} options.index - Album index in the source list
 * @param {string} options.albumId - Album identity string (artist::album::release_date)
 * @param {string} options.targetListId - Target list ID
 * @param {string} options.mode - Transfer mode: 'move' or 'copy'
 */
export async function transferAlbumToList(deps, options) {
  const { findAlbumByIdentity } = deps;
  const { index, albumId, targetListId, mode } = options;

  const { sourceAlbums } = resolveTransferLists(deps, targetListId);

  let album = sourceAlbums[index];

  // Verify the album at the given index matches the expected identity
  if (album && albumId) {
    const expectedId = createAlbumIdentity(album);
    if (expectedId !== albumId) {
      const result = findAlbumByIdentity(albumId);
      if (!result) throw new Error('Album not found');
      album = result.album;
    }
  } else if (!album) {
    throw new Error('Album not found');
  }

  await transferAlbumsToList(deps, { albums: [album], targetListId, mode });
}

/**
 * Create convenience helpers for album transfer with confirmation dialogs.
 *
 * @param {Object} transferDeps - Dependencies for transferAlbumToList
 * @param {Object} uiDeps - Additional UI dependencies
 * @param {Function} uiDeps.showConfirmation - Show confirmation dialog
 * @param {Function} uiDeps.showToast - Show toast notification
 * @param {Function} uiDeps.findAlbumByIdentity - Find album by identity string
 * @param {Function} uiDeps.getCurrentList - Get current list ID
 * @param {Function} uiDeps.getListMetadata - Get metadata for a list
 * @returns {Object} Transfer helpers
 */
export function createTransferHelpers(transferDeps, uiDeps) {
  const {
    showConfirmation,
    showToast,
    findAlbumByIdentity,
    getCurrentList,
    getListMetadata,
  } = uiDeps;

  async function moveAlbumToList(index, albumId, targetListId) {
    return transferAlbumToList(transferDeps, {
      index,
      albumId,
      targetListId,
      mode: 'move',
    });
  }

  async function copyAlbumToList(index, albumId, targetListId) {
    return transferAlbumToList(transferDeps, {
      index,
      albumId,
      targetListId,
      mode: 'copy',
    });
  }

  function getListNames(targetListId) {
    return {
      currentListName: transferListLabel(getListMetadata(getCurrentList())),
      targetListName: transferListLabel(getListMetadata(targetListId)),
    };
  }

  function confirmTransfer({ mode, title, message, subMessage, noun, run }) {
    const { verb } = TRANSFER_COPY[mode];
    const errorMessage = `Error ${mode === 'move' ? 'moving' : 'copying'} ${noun}`;
    showConfirmation(title, message, subMessage, verb, async () => {
      try {
        await run();
      } catch (error) {
        console.error(`${errorMessage}:`, error);
        showToast(
          error.code === 'LIST_CONFLICT' ||
            error.code === 'YEAR_LOCKED' ||
            error.code === 'LIST_REVISION_REQUIRED'
            ? error.message
            : errorMessage,
          'error'
        );
      }
    });
  }

  /**
   * Show confirmation modal for moving or copying one album to another list
   * @param {string} mode - 'move' or 'copy'
   * @param {string} albumId - Album identity string
   * @param {string} targetListId - Target list ID
   */
  function showTransferConfirmation(mode, albumId, targetListId) {
    if (!albumId || !targetListId) {
      console.error('Invalid albumId or targetListId');
      return;
    }

    const result = findAlbumByIdentity(albumId);
    if (!result) {
      showToast('Album not found - it may have been moved or removed', 'error');
      return;
    }

    const { album, index } = result;
    const { currentListName, targetListName } = getListNames(targetListId);
    const { verb } = TRANSFER_COPY[mode];

    confirmTransfer({
      mode,
      title: `${verb} Album`,
      message: `${verb} "${album.album}" by ${album.artist} to "${targetListName}"?`,
      subMessage:
        mode === 'move'
          ? `This will remove the album from "${currentListName}" and add it to "${targetListName}".`
          : `This will add the album to "${targetListName}" while keeping it in "${currentListName}".`,
      noun: 'album',
      run: () =>
        transferAlbumToList(transferDeps, {
          index,
          albumId,
          targetListId,
          mode,
        }),
    });
  }

  /**
   * Show confirmation modal for moving or copying several albums at once
   * @param {string} mode - 'move' or 'copy'
   * @param {Object[]} albums - Albums from the current list
   * @param {string} targetListId - Target list ID
   * @param {Object} [options]
   * @param {Function} [options.onSuccess] - Called after a completed transfer
   */
  function showBulkTransferConfirmation(
    mode,
    albums,
    targetListId,
    { onSuccess } = {}
  ) {
    if (!albums?.length || !targetListId) {
      console.error('Invalid albums or targetListId');
      return;
    }

    const { currentListName, targetListName } = getListNames(targetListId);
    const { verb } = TRANSFER_COPY[mode];
    const count = formatAlbumCount(albums.length);

    confirmTransfer({
      mode,
      title: `${verb} Albums`,
      message: `${verb} ${count} to "${targetListName}"?`,
      subMessage:
        mode === 'move'
          ? `This will remove them from "${currentListName}" and add them to "${targetListName}".`
          : `This will add them to "${targetListName}" while keeping them in "${currentListName}".`,
      noun: 'albums',
      run: async () => {
        const outcome = await transferAlbumsToList(transferDeps, {
          albums,
          targetListId,
          mode,
        });
        if (outcome.transferred.length > 0) onSuccess?.(outcome);
      },
    });
  }

  return {
    moveAlbumToList,
    copyAlbumToList,
    showMoveConfirmation: (albumId, targetListId) =>
      showTransferConfirmation('move', albumId, targetListId),
    showCopyConfirmation: (albumId, targetListId) =>
      showTransferConfirmation('copy', albumId, targetListId),
    showTransferConfirmation,
    showBulkTransferConfirmation,
  };
}
