import { createRealtimeSync as createRealtimeSyncDefault } from './realtime-sync.js';
import {
  liveAlbumPatches,
  compareVersions,
  normalizeVersion,
} from './realtime-album-patches.js';
import { getListWriteState, waitForListWrites } from './list-write-queue.js';
import { isListUnsaved } from './unsaved-lists.js';
import { stateEvents } from './state-events.js';

/**
 * Realtime sync composition helpers for app.js.
 */
export function createAppRealtimeSync(deps = {}) {
  const {
    createRealtimeSync = createRealtimeSyncDefault,
    getRealtimeSyncModuleInstance,
    setRealtimeSyncModuleInstance,
    getCurrentListId,
    getLists = () => ({}),
    getListData,
    apiCall,
    getListSaveState = () => ({ pending: 0, version: 0 }),
    waitForListSaves = async () => {},
    setListData,
    updateListNav,
    displayAlbums,
    refreshGroupsAndLists,
    showToast,
    logger = console,
    win = typeof window !== 'undefined' ? window : null,
  } = deps;
  const taxonomyRequests = new Map();
  const summaryRequests = new Map();
  const refreshGenerations = new Map();
  const albumPatches = liveAlbumPatches;
  const METADATA_PATCH_FIELDS = new Set([
    'album',
    'artist',
    'release_date',
    'country',
    'genre_1',
    'genre_2',
    'cover_image_url',
    'cover_image_format',
    'cover_image_updated_at',
    'cover_thumb_url',
    'cover_thumbnail_format',
    'cover_thumbnail_updated_at',
    'tracks',
    'summary',
    'summary_source',
  ]);

  function patchLoadedAlbumCopies(albumId, patch) {
    let currentListChanged = false;
    const currentListId = getCurrentListId();

    for (const [listId, list] of Object.entries(getLists() || {})) {
      const albums = getListData(listId);
      if (!Array.isArray(albums)) continue;

      const listChanged = albums.some((album) => album?.album_id === albumId);
      if (listChanged)
        setListData(
          listId,
          albums.map((album) =>
            album?.album_id === albumId ? { ...album, ...patch } : album
          ),
          false,
          { profile: list._dataProfile, acknowledged: { albumId, patch } }
        );
      if (listChanged && listId === currentListId) {
        currentListChanged = true;
      }
    }

    if (currentListChanged) {
      displayAlbums(getListData(currentListId));
    }
    stateEvents.publish(`album:${albumId}`);
    stateEvents.publish('albums');
  }

  function handleAlbumAvailabilityUpdated(data) {
    if (
      typeof data?.albumId !== 'string' ||
      !Array.isArray(data.availability) ||
      !Array.isArray(data.availabilityLinks)
    ) {
      logger.warn?.(
        '[RealtimeSync] Ignoring invalid availability update',
        data
      );
      return;
    }

    const patch = {
      availability: data.availability,
      availability_links: data.availabilityLinks,
    };
    albumPatches.remember(data.albumId, patch);
    patchLoadedAlbumCopies(data.albumId, patch);
  }

  function handleAlbumMetadataUpdated(data) {
    if (
      typeof data?.albumId !== 'string' ||
      !data.patch ||
      typeof data.patch !== 'object' ||
      Array.isArray(data.patch)
    ) {
      logger.warn?.('[RealtimeSync] Ignoring invalid metadata update', data);
      return;
    }

    const patch = Object.fromEntries(
      Object.entries(data.patch).filter(([field]) =>
        METADATA_PATCH_FIELDS.has(field)
      )
    );
    if (Object.keys(patch).length === 0) return;
    const acceptedPatch = albumPatches.remember(
      data.albumId,
      patch,
      data.metadataVersion
    );
    if (Object.keys(acceptedPatch).length === 0) return;
    patchLoadedAlbumCopies(data.albumId, acceptedPatch);
    // Unloaded lists only have a month-availability flag, not the album IDs
    // needed to update it locally when a release date changes.
    if (
      Object.hasOwn(acceptedPatch, 'release_date') &&
      Object.values(getLists()).some(
        (list) => list.year && list.count && !list._data
      )
    ) {
      return refreshGroupsAndLists();
    }
  }

  async function handleAlbumTaxonomyUpdated(data) {
    if (typeof data?.albumId !== 'string') return;

    const eventTimestamp = Date.parse(data.taxonomyUpdatedAt || '');
    const previousRequest = taxonomyRequests.get(data.albumId);
    // Transaction timestamps can predate the previous writer's timestamp.
    // Prefer versions assigned under the album lock when both events have one.
    const version = normalizeVersion(data.snapshot?.metadataVersion);
    if (version && previousRequest?.version) {
      if (compareVersions(version, previousRequest.version) <= 0) return;
    } else if (
      previousRequest?.timestamp &&
      Number.isFinite(eventTimestamp) &&
      eventTimestamp < previousRequest.timestamp
    ) {
      return;
    }
    const token = Symbol(data.albumId);
    taxonomyRequests.set(data.albumId, {
      token,
      version,
      timestamp: Number.isFinite(eventTimestamp)
        ? eventTimestamp
        : previousRequest?.timestamp || null,
    });

    try {
      const taxonomy =
        data.snapshot ??
        (await apiCall(
          `/api/albums/${encodeURIComponent(data.albumId)}/taxonomy`
        ));
      if (!taxonomy || typeof taxonomy !== 'object') {
        throw new Error('Invalid taxonomy response');
      }
      if (taxonomyRequests.get(data.albumId)?.token !== token) return;

      const responseTimestamp = Date.parse(taxonomy.taxonomy_updated_at || '');
      if (
        Number.isFinite(eventTimestamp) &&
        Number.isFinite(responseTimestamp) &&
        responseTimestamp < eventTimestamp
      ) {
        return;
      }
      const patch = {
        taxonomy: taxonomy.taxonomy,
        genre_1: taxonomy.genre_1,
        genre_2: taxonomy.genre_2,
        taxonomy_updated_at:
          taxonomy.taxonomy_updated_at ?? data.taxonomyUpdatedAt ?? null,
      };
      const accepted = albumPatches.remember(
        data.albumId,
        patch,
        taxonomy.metadataVersion
      );
      if (Object.keys(accepted).length)
        patchLoadedAlbumCopies(data.albumId, accepted);
    } catch (error) {
      logger.warn?.('[RealtimeSync] Failed to apply taxonomy update', {
        albumId: data.albumId,
        error,
      });
    }
  }

  async function handleAlbumSummaryUpdated(data) {
    if (typeof data?.albumId !== 'string') return;
    const { albumId } = data;
    const token = Symbol();
    const generation = albumPatches.generation;
    summaryRequests.set(albumId, token);
    try {
      const summary = await apiCall(
        `/api/albums/${encodeURIComponent(albumId)}/summary`
      );
      if (summaryRequests.get(albumId) !== token) return;
      const patch = albumPatches.reconcile(
        albumId,
        {
          summary: summary.summary || '',
          summary_source: summary.summarySource || '',
        },
        generation
      );
      albumPatches.remember(albumId, patch);
      patchLoadedAlbumCopies(albumId, patch);
    } finally {
      if (summaryRequests.get(albumId) === token)
        summaryRequests.delete(albumId);
    }
  }

  async function refreshList(listId, forceFullRebuild = false) {
    const generation = (refreshGenerations.get(listId) || 0) + 1;
    refreshGenerations.set(listId, generation);
    const requestPatchGeneration = albumPatches.generation;
    while (refreshGenerations.get(listId) === generation) {
      await waitForListSaves(listId);
      await waitForListWrites(listId);
      const writeState = getListWriteState(listId);
      const saveState = getListSaveState(listId);
      if (saveState.dirty || isListUnsaved(listId))
        return { wasLocalSave: true };
      const previousCount = getListData(listId)?.length;
      const data = await apiCall(`/api/lists/${encodeURIComponent(listId)}`);
      const current = getListSaveState(listId);
      const writes = getListWriteState(listId);
      if (writes.pending || writes.version !== writeState.version) continue;
      if (refreshGenerations.get(listId) !== generation)
        return { wasLocalSave: true };
      if (current.pending || current.version !== saveState.version) continue;
      albumPatches.applyAfter(data, requestPatchGeneration);
      setListData(listId, data);
      if (previousCount !== data.length) updateListNav();
      if (getCurrentListId() === listId)
        displayAlbums(data, { forceFullRebuild });
      return { wasLocalSave: false };
    }
    return { wasLocalSave: true };
  }

  function invalidateInactiveLists() {
    for (const [id, list] of Object.entries(getLists())) {
      const state = getListSaveState(id);
      if (
        id !== getCurrentListId() &&
        !state.pending &&
        !state.dirty &&
        !isListUnsaved(id, true) &&
        !getListWriteState(id).pending
      ) {
        list._data = null;
        list._dataProfile = null;
      }
    }
  }

  function getRealtimeSyncModule() {
    let realtimeSyncModule = getRealtimeSyncModuleInstance();
    if (!realtimeSyncModule) {
      realtimeSyncModule = createRealtimeSync({
        getCurrentList: () => getCurrentListId(),
        getListData,
        isMainList: (id) => getLists()[id]?.isMain,
        apiCall,
        onAlbumAvailabilityUpdated: handleAlbumAvailabilityUpdated,
        onAlbumMetadataUpdated: handleAlbumMetadataUpdated,
        onAlbumTaxonomyUpdated: handleAlbumTaxonomyUpdated,
        onAlbumSummaryUpdated: handleAlbumSummaryUpdated,
        refreshListData: (listId) => refreshList(listId),
        refreshListDataSilent: (listId) => refreshList(listId, true),
        refreshListNav: async () => {
          const id = getCurrentListId();
          const metadata = () => {
            const list = getLists()[id];
            return JSON.stringify([list?.name, list?.year, list?.isMain]);
          };
          const before = metadata();
          invalidateInactiveLists();
          await refreshGroupsAndLists();
          return id !== getCurrentListId() || before !== metadata();
        },
        showToast,
        displayAlbums,
        logger,
      });

      setRealtimeSyncModuleInstance(realtimeSyncModule);
    }

    return realtimeSyncModule;
  }

  function initializeRealtimeSync() {
    const sync = getRealtimeSyncModule();
    sync.connect();

    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('beforeunload', () => {
        sync.disconnect();
      });
    }
  }

  return {
    getRealtimeSyncModule,
    initializeRealtimeSync,
  };
}
