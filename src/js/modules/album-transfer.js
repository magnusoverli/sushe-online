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

import { isAlbumInList, isSameListItem } from '../utils/album-list-utils.js';
import { getListRevision } from './list-revisions.js';
import { createAlbumIdentity } from '../utils/album-identity.js';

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

function toTransferCopy(album) {
  const copy = { ...album };
  delete copy._id;
  delete copy.list_id;
  delete copy.listId;
  return copy;
}

function wasReportedDuplicate(album, duplicates) {
  return duplicates.some(
    (item) =>
      (item.album_id && item.album_id === album.album_id) ||
      (item.artist === album.artist && item.album === album.album)
  );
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

async function loadTargetAlbums(deps, targetListId) {
  const { getListData, setListData, apiCall } = deps;
  const cached = getListData(targetListId);
  if (cached) return cached;

  const fetched = await apiCall(
    `/api/lists/${encodeURIComponent(targetListId)}`
  );
  if (!Array.isArray(fetched))
    throw new Error('Unable to load destination list');
  if (setListData) setListData(targetListId, fetched);
  return fetched;
}

/**
 * Remove the transferred albums from the source list once the destination is
 * durable. Restores them locally if the source save fails, because the
 * destination already has them: they then exist in both lists.
 */
async function removeTransferredFromSource(deps, context) {
  const { getListData, saveList } = deps;
  const { sourceListId, sourceAlbums, sourceRevision, transferred } = context;

  // Re-read the source because realtime may have replaced its array.
  const latestSource = getListData(sourceListId) || sourceAlbums;
  const removals = transferred.map((album) => ({
    album,
    index: latestSource.findIndex((candidate) =>
      isSameListItem(candidate, album)
    ),
  }));
  if (removals.some(({ index }) => index < 0))
    throw new Error(
      `${transferred.length === 1 ? 'Album' : 'Albums'} copied, but the source changed. Review both lists.`
    );

  // Splice from the back so earlier indices stay valid; restore front-first.
  const byIndexDesc = [...removals].sort((a, b) => b.index - a.index);
  byIndexDesc.forEach(({ index }) => latestSource.splice(index, 1));
  try {
    await saveList(sourceListId, latestSource, undefined, {
      expectedRevision: sourceRevision,
    });
  } catch (error) {
    console.error('Error saving lists after move:', error);
    [...byIndexDesc]
      .reverse()
      .forEach(({ index, album }) => latestSource.splice(index, 0, album));
    throw error;
  }
}

/**
 * Transfer (move or copy) albums from the current list to a target list.
 *
 * Albums already in the target are skipped. The destination is written first
 * and the source only after that write is acknowledged, each in one request
 * regardless of how many albums are transferred.
 *
 * @param {Object} deps - Injected dependencies
 * @param {Function} deps.getCurrentList - Get current list ID
 * @param {Function} deps.getLists - Get all lists metadata map
 * @param {Function} deps.getListData - Get album array for a list
 * @param {Function} [deps.setListData] - Cache a fetched destination list
 * @param {Function} deps.getListMetadata - Get metadata for a list
 * @param {Function} deps.saveList - Save list to server
 * @param {Function} deps.displayAlbums - Render current list data
 * @param {Function} deps.showToast - Show toast notification
 * @param {Function} deps.apiCall - Make API call
 * @param {Object} options - Transfer options
 * @param {Object[]} options.albums - Albums from the current (source) list
 * @param {string} options.targetListId - Target list ID
 * @param {string} options.mode - 'move' or 'copy'
 * @returns {Promise<{ transferred: Object[], skipped: Object[] }>} Outcome
 */
export async function transferAlbumsToList(deps, options) {
  const { getCurrentList, getListData, getListMetadata, saveList } = deps;
  const { displayAlbums, showToast } = deps;
  const { targetListId, mode } = options;

  const { sourceListId, sourceAlbums } = resolveTransferLists(
    deps,
    targetListId
  );
  const sourceRevision = getListRevision(sourceListId);

  // Callers may hold albums from an older render; act on the live entries.
  const albums = (options.albums || []).map((album) =>
    sourceAlbums.find((candidate) => isSameListItem(candidate, album))
  );
  if (albums.length === 0 || albums.some((album) => !album))
    throw new Error('Album not found');

  const targetListName = getListMetadata(targetListId)?.name || 'Unknown';
  const targetAlbums = await loadTargetAlbums(deps, targetListId);

  if (albums.some((album) => !sourceAlbums.includes(album)))
    throw new Error('Source album changed while loading the destination');

  const skipped = albums.filter((album) => isAlbumInList(album, targetAlbums));
  const candidates = albums.filter((album) => !skipped.includes(album));
  if (candidates.length === 0) {
    showToast(
      albums.length === 1
        ? `"${albums[0].album}" already exists in "${targetListName}"`
        : `All ${formatAlbumCount(albums.length)} already exist in "${targetListName}"`,
      'error'
    );
    return { transferred: [], skipped };
  }

  // Add to the target; keep the source intact until that write is acknowledged.
  const copies = candidates.map(toTransferCopy);
  targetAlbums.push(...copies);

  let transferred = candidates;
  try {
    const outcome = await saveList(targetListId, targetAlbums);
    const duplicates = outcome?.duplicates || [];
    if (duplicates.length) {
      transferred = candidates.filter(
        (album) => !wasReportedDuplicate(album, duplicates)
      );
      if (transferred.length === 0)
        throw new Error(
          'Destination reported duplicates; the source was kept.'
        );
    }
  } catch (error) {
    console.error(`Error saving lists after ${mode}:`, error);

    // Undo the optimistic insertions, not unrelated items appended meanwhile.
    copies.forEach((copy) => {
      const pushedIndex = targetAlbums.indexOf(copy);
      if (pushedIndex !== -1) targetAlbums.splice(pushedIndex, 1);
    });

    throw error;
  }

  if (mode === 'move') {
    await removeTransferredFromSource(deps, {
      sourceListId,
      sourceAlbums,
      sourceRevision,
      transferred,
    });
  }

  if (mode === 'move' && getCurrentList() === sourceListId) {
    displayAlbums(getListData(sourceListId) || sourceAlbums);
  } else if (getCurrentList() === targetListId) {
    displayAlbums(getListData(targetListId) || targetAlbums);
  }

  const skippedCount = albums.length - transferred.length;
  showToast(describeOutcome(mode, transferred, skippedCount, targetListName));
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
      currentListName: getListMetadata(getCurrentList())?.name || 'Unknown',
      targetListName: getListMetadata(targetListId)?.name || 'Unknown',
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
        showToast(errorMessage, 'error');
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
