/**
 * List selection flow for app shell.
 *
 * Orchestrates immediate UI updates, optional list fetch, and preference save.
 */

import { createPostRenderScheduler } from './post-render-scheduler.js';
import { createListSelectionPreloader } from './list-selection-preload.js';
import { fetchCoreList, mergeListDetails } from './app-list-load-helpers.js';
import { getListRevision } from './list-revisions.js';
import { isListUnsaved } from './unsaved-lists.js';
import { liveAlbumPatches } from './realtime-album-patches.js';
import { getListWriteState, waitForListWrites } from './list-write-queue.js';
import {
  getLastSelectedList as getAppLastSelectedList,
  setLastSelectedList as setAppLastSelectedList,
} from './app-state.js';

export function createListSelection(deps = {}) {
  const doc = deps.doc || (typeof document !== 'undefined' ? document : null);
  const win = deps.win || (typeof window !== 'undefined' ? window : null);
  const storage =
    deps.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  const logger = deps.logger || console;
  const setTimeoutFn = deps.setTimeoutFn || setTimeout;
  const clearTimeoutFn = deps.clearTimeoutFn || clearTimeout;
  const getLastSelectedList =
    deps.getLastSelectedList || getAppLastSelectedList;
  const setLastSelectedList =
    deps.setLastSelectedList || setAppLastSelectedList;
  const createAbortController =
    deps.createAbortController || (() => new AbortController());
  const { schedulePostRenderTask } = deps.schedulePostRenderTask
    ? { schedulePostRenderTask: deps.schedulePostRenderTask }
    : createPostRenderScheduler({ win, setTimeoutFn });

  const {
    setCurrentListId,
    setCurrentRecommendationsYear,
    getCurrentListId,
    getRealtimeSyncModuleInstance,
    getLists,
    getLockedYears,
    updateListNavActiveState,
    updateHeaderTitle,
    showLoadingSpinner,
    getListData,
    isListDataLoaded,
    isListDataFullyLoaded,
    getListDataProfile,
    apiCall,
    setListData,
    displayAlbums,
    getListSaveState = () => ({ pending: 0, version: 0 }),
    waitForListSaves = async () => {},
    clearCommunitySelection,
    showToast,
  } = deps;
  const { preloadInitialCoverImages } = createListSelectionPreloader({
    win,
    setTimeoutFn,
    clearTimeoutFn,
    createImage: deps.createImage,
    logger,
  });
  let activeSelection = null;

  function beginSelection(listId) {
    activeSelection?.controller.abort();
    activeSelection = {
      controller: createAbortController(),
      listId,
      details: null,
    };
    return activeSelection;
  }

  function ownsSelection(selection) {
    return (
      selection === activeSelection &&
      !selection.controller.signal.aborted &&
      getCurrentListId() === selection.listId
    );
  }

  function isSelectionAbort(error, selection) {
    return error?.name === 'AbortError' || selection.controller.signal.aborted;
  }

  // A picker opened immediately after first paint can request the same details
  // before the deferred background task starts.
  function ensureListDetails(listId) {
    const selection = activeSelection;
    if (!selection || selection.listId !== listId || !ownsSelection(selection))
      return;
    selection.details ??= hydrateListDetails(selection).finally(() => {
      selection.details = null;
    });
    return selection.details;
  }

  async function hydrateListDetails(selection) {
    const { listId } = selection;
    if (!listId || isListDataFullyLoaded?.(listId)) return;

    try {
      await waitForListSaves(listId);
      await waitForListWrites(listId);
      const writeState = getListWriteState(listId);
      const patchGeneration = liveAlbumPatches.generation;
      const state = getListSaveState(listId);
      if (state.dirty || state.pending || !ownsSelection(selection)) return;
      const revision = getListRevision(listId);
      const base = getListData(listId);
      const url = `/api/lists/${encodeURIComponent(listId)}`;
      const options = { signal: selection.controller.signal };
      let fullData;
      if (revision != null && base?.every((item) => item._id)) {
        try {
          const response = await apiCall(`${url}?profile=details`, options);
          if (!ownsSelection(selection) || getListRevision(listId) !== revision)
            return;
          fullData = mergeListDetails(getListData(listId), revision, response);
        } catch (error) {
          if (
            isSelectionAbort(error, selection) ||
            ![400, 404].includes(error.status)
          )
            throw error;
        }
      }
      if (!fullData && ownsSelection(selection)) {
        // A full response can replace editable fields and advance the revision.
        // Leave the current snapshot intact while an editor owns a draft.
        if (isListUnsaved(listId, true)) return;
        fullData = await apiCall(url, options);
        if (isListUnsaved(listId, true)) return;
      }
      if (!ownsSelection(selection) || getListRevision(listId) !== revision)
        return;
      const current = getListSaveState(listId);
      const writes = getListWriteState(listId);
      if (writes.pending || writes.version !== writeState.version) return;
      if (current.pending || current.dirty || current.version !== state.version)
        return;

      liveAlbumPatches.applyAfter(fullData, patchGeneration);
      setListData(listId, fullData, true, { profile: 'full' });
      if (ownsSelection(selection)) {
        displayAlbums(fullData, { hydrate: true });
      }
    } catch (error) {
      if (isSelectionAbort(error, selection)) return;
      logger.warn('Failed to hydrate list details:', error);
    }
  }

  function scheduleCurrentListTask(selection, task, options) {
    schedulePostRenderTask(() => {
      if (!ownsSelection(selection)) return;
      task();
    }, options);
  }

  function rememberSelection(listId) {
    try {
      if (listId) storage?.setItem('lastSelectedList', listId);
      else storage?.removeItem('lastSelectedList');
    } catch (error) {
      if (error?.name === 'QuotaExceededError') {
        logger.warn(
          'LocalStorage quota exceeded, skipping lastSelectedList save'
        );
      }
    }
  }

  function showEmptyListState(container) {
    if (!container) return;
    container.innerHTML = `
      <div class="empty-state grain relative text-center text-faint mt-20">
        <p class="text-xl mb-2">No list selected</p>
        <p class="text-sm">Create or import a list to get started</p>
      </div>
    `;
  }

  async function selectList(listId, options = {}) {
    const selection = beginSelection(listId);
    try {
      const previousListId = getCurrentListId();

      clearCommunitySelection?.();
      setCurrentListId(listId);
      setCurrentRecommendationsYear(null);

      const rtSync = getRealtimeSyncModuleInstance();
      if (rtSync) {
        if (previousListId && previousListId !== listId) {
          rtSync.unsubscribeFromList(previousListId);
        }
        if (listId) {
          rtSync.subscribeToList(listId);
        }
      }

      const meta = getLists()[listId];
      const listName = meta?.name || '';
      updateListNavActiveState(listId);
      updateHeaderTitle(listName);

      const fab = doc?.getElementById('addAlbumFAB');
      const checkLock = meta?.isMain && meta.year ? getLockedYears : null;
      if (fab) {
        fab.disabled = Boolean(checkLock);
        fab.style.display = listId ? 'flex' : 'none';
      }

      const container = doc?.getElementById('albumContainer');
      rememberSelection(listId);
      if (!listId) {
        showEmptyListState(container);
        setLastSelectedList(null);
        return;
      }
      if (container) showLoadingSpinner(container);

      try {
        let data = getListData(listId);
        const needsFetch = options.forceRefresh || !isListDataLoaded(listId);

        if (needsFetch) {
          await waitForListSaves(listId);
          await waitForListWrites(listId);
          if (!ownsSelection(selection)) return;
          const writeState = getListWriteState(listId);
          const saveState = getListSaveState(listId);
          const patchGeneration = liveAlbumPatches.generation;
          const payload = await fetchCoreList(apiCall, listId, {
            signal: selection.controller.signal,
          });
          if (!ownsSelection(selection)) return;
          data = payload.items;
          liveAlbumPatches.applyAfter(data, patchGeneration);
          const currentWrites = getListWriteState(listId);
          const currentSave = getListSaveState(listId);
          if (
            currentWrites.pending ||
            currentWrites.version !== writeState.version ||
            currentSave.dirty ||
            currentSave.pending ||
            currentSave.version !== saveState.version
          ) {
            data = getListData(listId) || data;
          } else setListData(listId, data, true, { profile: payload.profile });
        }

        if (ownsSelection(selection)) {
          // Start downloads immediately, but only the edit lock gates rendering.
          void preloadInitialCoverImages(data).catch((error) =>
            logger.warn('Cover preload failed', error)
          );
          await checkLock?.();
          if (!ownsSelection(selection)) return;

          displayAlbums(getListData(listId) || data, {
            forceFullRebuild: true,
          });

          const loadedProfile = getListDataProfile?.(listId) || 'full';
          if (loadedProfile !== 'full') {
            scheduleCurrentListTask(
              selection,
              () => {
                ensureListDetails(listId);
              },
              { timeoutMs: 2500 }
            );
          }
        }
      } catch (error) {
        if (isSelectionAbort(error, selection)) return;
        logger.warn('Failed to fetch list data:', error);
        showToast('Error loading list data', 'error');
      }

      if (ownsSelection(selection) && listId !== getLastSelectedList()) {
        apiCall('/api/user/last-list', {
          method: 'POST',
          body: JSON.stringify({ listId }),
          signal: selection.controller.signal,
        })
          .then(() => {
            if (ownsSelection(selection)) {
              setLastSelectedList(listId);
            }
          })
          .catch((error) => {
            if (isSelectionAbort(error, selection)) return;
            logger.warn('Failed to save list preference:', error);
          });
      }
    } catch (_error) {
      showToast('Error loading list', 'error');
    }
  }

  return {
    selectList,
    ensureListDetails,
  };
}
