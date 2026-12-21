// Import static data at build time
import genresText from '../data/genres.txt?raw';
import countriesText from '../data/countries.txt?raw';
import { createAlbumDisplay } from './modules/album-display.js';
import { createContextMenus } from './modules/context-menus.js';
import { createMobileUI } from './modules/mobile-ui.js';
import { createListNav } from './modules/list-nav.js';
import { createEditableFields } from './modules/editable-fields.js';
import { createSorting } from './modules/sorting.js';
import { createImportConflictHandler } from './modules/import-export.js';
// Date utilities are imported directly by modules that need them
import { createAppRealtimeSync } from './modules/app-realtime-sync.js';
import { showToast } from './modules/toast.js';
import {
  showConfirmation,
  showReasoningModal,
  showViewReasoningModal,
  showDisqualificationReasonModal,
} from './modules/modals.js';
import { positionContextMenu } from './modules/context-menu.js';
import { escapeHtml, escapeHtmlAttr } from './utils/html-utils.js';
import { checkListSetupStatus } from './modules/list-setup-wizard.js';
// settings-drawer.js is loaded on demand (see initializeSettingsDrawer) so its
// large renderer/handler subtree (incl. admin-only code) stays off the boot path.
import { createActionSheet } from './modules/ui-factories.js';
import {
  invalidateLockedYearsCache,
  isListLocked,
  isListLockedSync,
  isYearLockedSync,
  getLockedYears,
  onYearLocksLoaded,
  showYearLockUI,
  clearYearLockUI,
} from './modules/year-lock.js';
import { formatTime as formatTrackTime } from './utils/time-utils.js';
import { parseStaticList } from './utils/static-data.js';
import { groupListsByYear } from './utils/list-grouping.js';
import {
  editRecommendationReasoning,
  removeRecommendation,
} from './utils/recommendation-actions.js';
import { createContextSubmenuController } from './utils/context-submenu-controller.js';
import { createLazyModule } from './utils/lazy-module.js';
import {
  computeListDiff,
  createDebouncedSave,
} from './utils/save-optimizer.js';
import { createRecommendations } from './modules/recommendations.js';
import { createTrackSelection } from './modules/track-selection.js';
import { createListCrud } from './modules/list-crud.js';
import { init as initColumnConfig } from './modules/column-config.js';
import { createPlayback } from './modules/playback.js';
import { createAlbumContextMenu } from './modules/album-context-menu.js';
import { createAppShellUi } from './modules/app-shell-ui.js';
import { createListSelection } from './modules/list-selection.js';
import { createYearLockStatusRefresh } from './modules/year-lock-status-refresh.js';
import { createLockCountdown } from './modules/lock-countdown.js';
import { stateEvents } from './modules/state-events.js';
import { createAppStartupUi } from './modules/app-startup-ui.js';
import { createAppBootstrap } from './modules/app-bootstrap.js';
import { registerAppGlobalEvents } from './modules/app-global-events.js';
import { registerAppWindowGlobals } from './modules/app-window-globals.js';
import {
  APP_ACTIONS,
  defineAppAction,
  definePanelAction,
  installAppActionDelegation,
} from './modules/app-actions.js';
import { createMobileDrawer } from './modules/mobile-drawer.js';
import { createAppDiscoveryImport } from './modules/app-discovery-import.js';
import { createAppServiceIntegrations } from './modules/app-service-integrations.js';
import { createMainStatusToggler } from './modules/app-main-status.js';
import { createAppListOperations } from './modules/app-list-operations.js';
import { createAppAlbumNavigation } from './modules/app-album-navigation.js';
import { apiCall } from './modules/api-client.js';
import { registerListActions } from './modules/list-actions.js';
import { createAlbumSearch } from './modules/album-search.js';
import { createHeaderSearchToggle } from './modules/header-search-toggle.js';
import { createAlbumFlash } from './modules/album-search-flash.js';
import { createMobileAlbumSearch } from './modules/mobile-album-search.js';
import { createEmojiAutocomplete } from './modules/emoji-autocomplete.js';
import { createNowPlayingRowHighlight } from './modules/now-playing-row-highlight.js';
import { createAlbumSelection } from './modules/album-selection.js';
import { isMobileViewport, onViewportChange } from './utils/viewport.js';
import { createCommunityViewer } from './modules/community-viewer.js';
import { createAotyView } from './modules/aoty-view.js';
import { createReleaseMonthView } from './modules/release-month-view.js';

// Centralized state store
import {
  getLists,
  setLists,
  getListData,
  setListData,
  getListDataProfile,
  getListMetadata,
  updateListMetadata,
  findListByName,
  isListDataLoaded,
  isListDataFullyLoaded,
  getGroups,
  getGroup,
  getSortedGroups,
  updateGroupsFromServer,
  getCurrentListId,
  setCurrentListId,
  isViewingRecommendations,
  getCurrentRecommendationsYear,
  setCurrentRecommendationsYear,
  getContextAlbum as getContextAlbumState,
  setContextAlbum as setContextAlbumState,
  getContextList as getContextListState,
  setContextList as setContextListState,
  getContextGroup as getContextGroupState,
  setContextGroup as setContextGroupState,
  getPendingImport as getPendingImportState,
  setPendingImport as setPendingImportState,
  getTrackAbortController as getTrackAbortControllerState,
  setTrackAbortController as setTrackAbortControllerState,
  getMusicServicesModule,
  setMusicServicesModule,
  getImportExportModule,
  setImportExportModule,
  getRealtimeSyncModule as getRealtimeSyncModuleInstance,
  setRealtimeSyncModule as setRealtimeSyncModuleInstance,
  markLocalSave,
  getLastSavedSnapshots,
  createListSnapshot,
  saveSnapshotToStorage,
  loadSnapshotFromStorage,
  clearSnapshotFromStorage,
  getAvailableGenres,
  setAvailableGenres,
  getAvailableCountries,
  setAvailableCountries,
  isSidebarDragActive,
  setRecommendationYears,
  yearHasRecommendations,
  getCurrentUser,
} from './modules/app-state.js';

// Initialize centralized state: computed values
setAvailableGenres(parseStaticList(genresText));
setAvailableCountries(parseStaticList(countriesText));

function setPendingImportData(data) {
  const pending = getPendingImportState();
  setPendingImportState(data, pending.filename);
}

function setPendingImportFilenameValue(filename) {
  const pending = getPendingImportState();
  setPendingImportState(pending.data, filename);
}

// ============ LOCAL STATE ============
// State variables scoped to app.js — passed to extracted modules via DI getters/setters.
// The canonical shared state (lists, groups, currentListId, etc.) lives in app-state.js.

const { showLoadingSpinner, updateHeaderTitle } = createAppShellUi();
const lockCountdown = createLockCountdown({
  doc: document,
  getActiveList: () => getListMetadata(getCurrentListId()),
});
stateEvents.subscribe(['view', 'lists'], lockCountdown.refresh);

const communityViewer = createCommunityViewer({
  apiCall,
  setCurrentListId,
  getCurrentListId,
  setCurrentRecommendationsYear,
  getRealtimeSyncModuleInstance,
  updateListNavActiveState,
  updateHeaderTitle,
  showLoadingSpinner,
  showToast,
  playAlbumByMetadata: (artist, album, options) =>
    getPlaybackModule().playAlbumByMetadata(artist, album, options),
  deactivateOwnedView: () => getAlbumDisplayModule().deactivate(),
  attachDesktopCoverPreview: (image) =>
    getAlbumDisplayModule().attachDesktopCoverPreview(image),
  closeCoverPreview: () => getAlbumDisplayModule().closeCoverPreview(),
  doc: document,
});

function getActiveCommunityListId() {
  return communityViewer.getActiveCommunityListId();
}

// Leave the current view for a read-only one that has no list ID.
function enterReadOnlyView(title) {
  communityViewer.clearSelection();
  getAlbumDisplayModule().deactivate();
  const previous = getCurrentListId();
  if (previous) getRealtimeSyncModuleInstance()?.unsubscribeFromList(previous);
  setCurrentListId('');
  setCurrentRecommendationsYear(null);
  updateListNavActiveState('');
  updateHeaderTitle(title, { readOnly: true });
  showLoadingSpinner(document.getElementById('albumContainer'));
}

const aotyView = createAotyView({
  apiCall,
  showToast,
  doc: document,
  enterView(title) {
    releaseMonths.clearSelection();
    clearYearLockUI();
    enterReadOnlyView(title);
  },
  onActiveChange: () => getListNavModule().updateAotyActiveState(),
  showMenu: (year, x, y) => getListNavModule().showAotyMenu(year, x, y),
});

const releaseMonths = createReleaseMonthView({
  apiCall,
  getLists,
  getCurrentUser,
  getAlbumDisplay: () => getAlbumDisplayModule(),
  toggleMobileLists: () => mobileDrawer.toggle(),
  enterView(title) {
    aotyView.clearSelection();
    enterReadOnlyView(title);
  },
});

export function selectCommunityList(listId, summary) {
  releaseMonths.clearSelection();
  aotyView.clearSelection();
  clearYearLockUI();
  return communityViewer.selectCommunityList(listId, summary);
}

const {
  convertFlashToToast,
  initializeSidebarCollapse,
  registerBeforeUnloadListSaver,
  cleanupLegacyListCache,
  hydrateSidebarFromCachedNames,
} = createAppStartupUi({ showToast, logger: console });

const { initializeFileImportHandlers, openImportFilePicker } =
  createAppDiscoveryImport({
    showToast,
    getLists,
    selectList,
    importList,
    updateListNav,
    setPendingImport: setPendingImportData,
    setPendingImportFilename: setPendingImportFilenameValue,
  });

const appServiceIntegrations = createAppServiceIntegrations({
  getMusicServicesModule,
  setMusicServicesModule,
  getImportExportModule,
  setImportExportModule,
  showToast,
  getListData,
  getListMetadata,
});

const albumDeepLinkFlash = createAlbumFlash({
  doc: document,
  win: window,
  getListData,
});

const appListOperations = createAppListOperations({
  apiCall,
  showToast,
  getLists,
  setLists,
  setListData,
  updateListMetadata,
  updateGroupsFromServer,
  getCurrentListId,
  selectList,
  focusAlbum: albumDeepLinkFlash.flash,
  updateListNav,
  updateHeaderTitle,
  setRecommendationYears,
  loadSnapshotFromStorage,
  getLastSavedSnapshots,
  createListSnapshot,
  saveSnapshotToStorage,
  markLocalSave,
  computeListDiff,
  logger: console,
});

const getEmojiAutocompleteModule = createLazyModule(() =>
  createEmojiAutocomplete()
);

/**
 * Refresh which years have recommendations and rebuild the sidebar.
 * Called after adding/removing recommendations to keep sidebar in sync.
 */
async function refreshRecommendationYears() {
  try {
    const data = await apiCall('/api/recommendations/years');
    setRecommendationYears(data.years || []);
    updateListNav();
  } catch (_err) {
    // Non-critical — sidebar just won't update until next page load
  }
}

/**
 * Get or initialize the recommendations module
 * Uses lazy initialization since it depends on many app.js functions
 */
const getRecommendationsModule = createLazyModule(() =>
  createRecommendations({
    isListLockedSync,
    getLockedYears,
    apiCall,
    showToast,
    showConfirmation,
    showReasoningModal,
    showViewReasoningModal,
    escapeHtml,
    escapeHtmlAttr,
    positionContextMenu,
    createActionSheet,
    groupListsByYear,
    editRecommendationReasoning,
    removeRecommendation,
    getListData,
    setListData,
    getLists,
    getCurrentListId,
    setCurrentListId,
    getCurrentRecommendationsYear,
    setCurrentRecommendationsYear,
    getRealtimeSyncModuleInstance,
    hideAllContextMenus,
    updateListNav,
    updateListNavActiveState,
    updateHeaderTitle,
    showLoadingSpinner,
    refreshRecommendationYears,
    playAlbumByMetadata: (artist, album, options) =>
      getPlaybackModule().playAlbumByMetadata(artist, album, options),
    showPlayAlbumSubmenuForAlbum: (album, menuOptions) =>
      getPlaybackModule().showPlayAlbumSubmenuForAlbum(album, menuOptions),
    createContextSubmenuController,
  })
);

/**
 * Get or initialize the track selection module
 */
const getTrackSelectionModule = createLazyModule(() =>
  createTrackSelection({
    apiCall,
    ensureListDetails: (id) => getListSelectionModule().ensureListDetails(id),
    showToast,
    getListData,
    getCurrentListId: () => getCurrentListId(),
    formatTrackTime,
    refreshAlbumDisplay: () =>
      getAlbumDisplayModule().displayAlbums(
        getListData(getCurrentListId()) || []
      ),
    playSpecificTrack: (index, trackName) =>
      playSpecificTrack(index, trackName),
    getNowPlaying: (album, titles) =>
      nowPlayingRowHighlight.getPickPlayback(album, titles),
    createActionSheet,
  })
);

// Convenience wrappers for track utilities (used in DI bags and window globals)
function getTrackName(track) {
  return getTrackSelectionModule().getTrackName(track);
}
function getTrackLength(track) {
  return getTrackSelectionModule().getTrackLength(track);
}
export function fetchTracksForAlbum(album, signal) {
  return getTrackSelectionModule().fetchTracksForAlbum(album, signal);
}
function openTrackPicker(options) {
  return getTrackSelectionModule().openTrackPicker(options);
}

/**
 * Get or initialize the list CRUD module
 * Uses lazy initialization to avoid dependency ordering issues
 */
const getListCrudModule = createLazyModule(() =>
  createListCrud({
    isListLockedSync,
    apiCall,
    showToast,
    showConfirmation,
    refreshGroupsAndLists,
    getSortedGroups,
    getGroup,
    getListMetadata,
    getLists,
    findListByName,
    getCurrentListId,
    updateListNav,
    selectList,
    getCurrentContextGroup: () => getContextGroupState(),
    setCurrentContextGroup: (val) => {
      setContextGroupState(val);
    },
  })
);
// Wrapper functions for list-crud module
function openRenameCategoryModal(groupId, currentName) {
  return getListCrudModule().openRenameCategoryModal(groupId, currentName);
}
function openRenameModal(listId) {
  return getListCrudModule().openRenameModal(listId);
}

/**
 * Get or initialize the playback module
 * Uses lazy initialization to avoid dependency ordering issues
 */
const getPlaybackModule = createLazyModule(() =>
  createPlayback({
    getListData,
    getCurrentListId,
    getContextAlbum: () => getContextAlbumState(),
    findAlbumByIdentity,
    playAlbumSafe,
    showServicePicker,
    getDeviceIcon,
  })
);
// Wrapper functions for playback module
function playAlbum(index) {
  return getPlaybackModule().playAlbum(index);
}
function playSpecificTrack(index, trackName) {
  return getPlaybackModule().playSpecificTrack(index, trackName);
}
function playAlbumOnDeviceMobile(albumId, deviceId) {
  return getPlaybackModule().playAlbumOnDeviceMobile(albumId, deviceId);
}
function showPlayAlbumSubmenu() {
  return getPlaybackModule().showPlayAlbumSubmenu();
}

const nowPlayingRowHighlight = createNowPlayingRowHighlight({
  getCurrentList: () => getCurrentListId(),
  getListData,
});
nowPlayingRowHighlight.initialize();

// Desktop multi-row selection for the album context menu. Only the owned list
// view takes part: not mobile, community lists or recommendations.
const albumSelection = createAlbumSelection({
  getCurrentList: () => getCurrentListId(),
  getListData,
  isEnabled: () =>
    !isMobileViewport() &&
    !releaseMonths.getActive() &&
    !aotyView.getActiveYear() &&
    !getActiveCommunityListId() &&
    !isViewingRecommendations(),
  onModifierClick: () => hideAllContextMenus(),
});
albumSelection.initialize();

/**
 * Get or initialize the album context menu module
 * Uses lazy initialization to avoid dependency ordering issues
 */
const getAlbumContextMenuModule = createLazyModule(() =>
  createAlbumContextMenu({
    apiCall,
    getListData,
    getLists,
    getCurrentListId,
    getCurrentRecommendationsYear,
    getContextAlbum: () => getContextAlbumState(),
    setContextAlbum: (index, albumId) => {
      setContextAlbumState(index, albumId);
    },
    getTrackAbortController: () => getTrackAbortControllerState(),
    setTrackAbortController: (val) => {
      setTrackAbortControllerState(val);
    },
    findAlbumByIdentity,
    showMobileEditForm,
    showMobileEditFormSafe,
    showPlayAlbumSubmenu,
    showConfirmation,
    showToast,
    saveList,
    selectList,
    getRecommendationsModule: () => getRecommendationsModule(),
    getLockedYears,
    isYearLockedSync,
    isViewingRecommendations,
    selectAlbumsForContextMenu: (album) =>
      albumSelection.selectForContextMenu(album),
    clearAlbumSelection: () => albumSelection.clear(),
    createContextSubmenuController,
    setListData,
    displayAlbums,
    updateListNav,
    showDisqualificationReasonModal,
    refreshLockedYearStatus: () => refreshLockedYearStatus(),
  })
);
// Wrapper functions for album context menu module
function hideAllContextMenus() {
  return getAlbumContextMenuModule().hideAllContextMenus();
}
function initializeAlbumContextMenu() {
  return getAlbumContextMenuModule().initializeAlbumContextMenu();
}

/**
 * Get or initialize the album display module
 * Uses lazy initialization to avoid dependency ordering issues
 */
const getAlbumDisplayModule = createLazyModule(() =>
  createAlbumDisplay({
    refreshLockCountdown: lockCountdown.refresh,
    getLists,
    apiCall,
    getListData,
    getListMetadata,
    getCurrentList: () => getCurrentListId(),
    isCommunityView: () => !!getActiveCommunityListId(),
    isMonthView: () => !!releaseMonths.getActive(),
    saveList,
    showToast,
    makeCountryEditable,
    makeGenreEditable,
    makeCommentEditable,
    makeComment2Editable,
    openTrackPicker,
    showMobileAlbumMenu,
    showMobileSummarySheet,
    playAlbumByMetadata: (artist, album, options) =>
      getPlaybackModule().playAlbumByMetadata(artist, album, options),
    playTrackSafe: (albumId) => getPlaybackModule().playTrackSafe(albumId),
    playSpecificTrack,
    reapplyNowPlayingHighlight: () => nowPlayingRowHighlight.apply(),
    reapplyRowSelection: () => albumSelection.apply(),
    showAlbumContextMenu: (options) =>
      getAlbumContextMenuModule().showAlbumContextMenu(options),
    getTrackName,
    getTrackLength,
    formatTrackTime,
    initializeUnifiedSorting,
    destroySorting,
  })
);

// Wrapper functions that delegate to the module
export function displayAlbums(albums, options = {}) {
  return getAlbumDisplayModule().displayAlbums(albums, options);
}

function updatePositionNumbers(container, isMobile) {
  return getAlbumDisplayModule().updatePositionNumbers(container, isMobile);
}

/**
 * Get or initialize the context menus module
 * Uses lazy initialization to avoid dependency ordering issues
 */
const getContextMenusModule = createLazyModule(() =>
  createContextMenus({
    getListData,
    getListMetadata,
    getCurrentList: () => getCurrentListId(),
    getLists,
    selectList,
    showToast,
    showConfirmation,
    apiCall,
    downloadListAsJSON,
    downloadListAsPDF,
    downloadListAsCSV,
    updatePlaylist,
    openRenameModal,
    updateListNav,
    updateListMetadata,
    clearSnapshotFromStorage,
    getContextList: () => getContextListState(),
    setContextList: (listId) => {
      setContextListState(listId);
    },
    toggleMainStatus,
    getSortedGroups,
    refreshGroupsAndLists,
  })
);

// Wrapper functions for context menus module
function getDeviceIcon(type) {
  return getContextMenusModule().getDeviceIcon(type);
}

function initializeContextMenu() {
  return getContextMenusModule().initializeContextMenu();
}

/**
 * Get or initialize the mobile UI module
 * Uses lazy initialization to avoid dependency ordering issues
 */
const getMobileUIModule = createLazyModule(() =>
  createMobileUI({
    getListData,
    getListMetadata,
    getCurrentList: () => getCurrentListId(),
    getLists,
    setListData,
    saveList,
    selectList,
    showToast,
    showConfirmation,
    apiCall,
    displayAlbums,
    updateListNav,
    openTrackPicker,
    playAlbum,
    playAlbumOnDeviceMobile,
    openRenameModal,
    downloadListAsJSON,
    downloadListAsPDF,
    downloadListAsCSV,
    updatePlaylist,
    toggleMainStatus,
    getDeviceIcon,
    getAvailableCountries,
    getAvailableGenres,
    attachEmojiAutocomplete: (textarea) =>
      getEmojiAutocompleteModule().attach(textarea),
    runAlbumAction: (...args) =>
      getAlbumContextMenuModule().runAlbumAction(...args),
    getSortedGroups,
    refreshGroupsAndLists,
    isViewingRecommendations,
    openRenameCategoryModal,
    clearSnapshotFromStorage,
    getCurrentUser: () => getCurrentUser() || {},
    getLockedYears,
    isYearLockedSync,
  })
);

// Wrapper functions for mobile UI module
function showMobileAlbumMenu(indexOrElement) {
  return getMobileUIModule().showMobileAlbumMenu(indexOrElement);
}

function showMobileListMenu(listId, options) {
  return getMobileUIModule().showMobileListMenu(listId, options);
}

function showMobileCategoryMenu(groupId, groupName, isYearGroup) {
  return getMobileUIModule().showMobileCategoryMenu(
    groupId,
    groupName,
    isYearGroup
  );
}

function showMobileEditForm(index) {
  return getMobileUIModule().showMobileEditForm(index);
}

function showMobileSummarySheet(summary, albumName, artist, albumId, source) {
  return getMobileUIModule().showMobileSummarySheet(
    summary,
    albumName,
    artist,
    albumId,
    source
  );
}

function showMobileEditFormSafe(albumId) {
  return getMobileUIModule().showMobileEditFormSafe(albumId);
}

function playAlbumSafe(albumId) {
  return getMobileUIModule().playAlbumSafe(albumId);
}

function findAlbumByIdentity(albumId) {
  return getMobileUIModule().findAlbumByIdentity(albumId);
}

/**
 * Refresh groups and lists from server
 * Used after drag-and-drop reordering
 */
async function refreshGroupsAndLists() {
  return appListOperations.refreshGroupsAndLists();
}

const getListNavModule = createLazyModule(() =>
  createListNav({
    getLists,
    getListMetadata,
    getGroups,
    getSortedGroups,
    getCurrentList: () => getCurrentListId(),
    selectList,
    hideAllContextMenus,
    positionContextMenu,
    toggleMobileLists: () => mobileDrawer.toggle(),
    setCurrentContextList: (listName) => {
      setContextListState(listName);
    },
    setCurrentContextGroup: (group) => {
      setContextGroupState(group);
    },
    apiCall,
    showToast,
    refreshGroupsAndLists,
    yearHasRecommendations,
    getCurrentUser: () => getCurrentUser() || {},
    showMobileListMenu,
    showMobileCategoryMenu,
    selectRecommendations,
    getCurrentRecommendationsYear,
    selectCommunityList,
    getActiveCommunityListId,
    selectAotyYear: (year) => aotyView.select(year),
    getActiveAotyYear: () => aotyView.getActiveYear(),
    releaseMonths,
    getLockedYears,
  })
);

// Wrapper functions for list navigation module
function updateListNav(initialActiveListId = null) {
  return getListNavModule().updateListNav(initialActiveListId);
}

function collapseGroupsForActiveList() {
  return getListNavModule().collapseGroupsForActiveList();
}

const mobileDrawer = createMobileDrawer({
  collapseGroupsForActiveList,
  isSidebarDragActive,
});

function refreshCommunityLists() {
  return getListNavModule().refreshCommunityLists();
}

function refreshAotyYears() {
  return getListNavModule().refreshAotyYears();
}

function updateListNavActiveState(
  activeListId,
  activeRecommendationsYear = null,
  activeCommunityListId = getActiveCommunityListId()
) {
  return getListNavModule().updateListNavActiveState(
    activeListId,
    activeRecommendationsYear,
    activeCommunityListId
  );
}

/**
 * Get or initialize the editable fields module
 * Uses lazy initialization to avoid dependency ordering issues
 */
const getEditableFieldsModule = createLazyModule(() =>
  createEditableFields({
    getListData,
    getCurrentList: () => getCurrentListId(),
    apiCall,
    showToast,
    getAvailableCountries,
    getAvailableGenres,
    getListMetadata,
    isListLockedSync,
    refreshLockedYearStatus: () => refreshLockedYearStatus(),
    attachEmojiAutocomplete: (textarea) =>
      getEmojiAutocompleteModule().attach(textarea),
  })
);

// Wrapper functions for editable fields module
function makeCountryEditable(countryDiv, albumIndex) {
  return getEditableFieldsModule().makeCountryEditable(countryDiv, albumIndex);
}

function makeGenreEditable(genreDiv, albumIndex, genreField) {
  return getEditableFieldsModule().makeGenreEditable(
    genreDiv,
    albumIndex,
    genreField
  );
}

function makeCommentEditable(commentDiv, albumIndex) {
  return getEditableFieldsModule().makeCommentEditable(commentDiv, albumIndex);
}

function makeComment2Editable(commentDiv, albumIndex) {
  return getEditableFieldsModule().makeComment2Editable(commentDiv, albumIndex);
}

/**
 * Get or initialize the sorting module
 * Uses lazy initialization to avoid dependency ordering issues
 */
const getSortingModule = createLazyModule(() =>
  createSorting({
    getListData,
    getCurrentList: () => getCurrentListId(),
    debouncedSaveList,
    debouncedSaveReorder: appListOperations.debouncedSaveReorder,
    flushReorder: appListOperations.flushReorder,
    updatePositionNumbers,
    getListMetadata,
    showToast,
    // Dragging moves one row; a multi-row selection does not carry along.
    onDragStart: () => albumSelection.clear(),
  })
);

// Wrapper functions for sorting module
function initializeUnifiedSorting(container, isMobile) {
  return getSortingModule().initializeUnifiedSorting(container, isMobile);
}

function destroySorting(container) {
  return getSortingModule().destroySorting(container);
}

/**
 * Get or initialize the import conflict handler module
 * Uses lazy initialization to avoid dependency ordering issues
 */
const getImportConflictModule = createLazyModule(() =>
  createImportConflictHandler({
    isListLockedSync,
    getListData,
    getLists,
    findListByName,
    saveList,
    importList,
    selectList,
    updateListNav,
    getPendingImport: () => getPendingImportState(),
    setPendingImport: (data, filename) => {
      setPendingImportState(data, filename);
    },
  })
);

// Wrapper function for import conflict handling
function initializeImportConflictHandling() {
  return getImportConflictModule().initializeImportConflictHandling();
}

const { initializeRealtimeSync } = createAppRealtimeSync({
  getListSaveState: appListOperations.getListSaveState,
  waitForListSaves: appListOperations.waitForListSaves,
  getRealtimeSyncModuleInstance,
  setRealtimeSyncModuleInstance,
  getCurrentListId,
  getLists,
  getListData,
  apiCall,
  setListData,
  updateListNav,
  displayAlbums,
  refreshGroupsAndLists,
  showToast,
  logger: console,
});

const toggleMainStatus = createMainStatusToggler({
  getListMetadata,
  getSortedGroups,
  refreshLockedYearStatus: (year) => refreshLockedYearStatus(year),
  showToast,
  apiCall,
  updateListMetadata,
  updateListNav,
  getCurrentListId,
  getListData,
  displayAlbums,
  logger: console,
});

registerAppGlobalEvents({ hideAllContextMenus });

// Show modal to choose a music service
async function showServicePicker(hasSpotify, hasTidal) {
  return appServiceIntegrations.showServicePicker(hasSpotify, hasTidal);
}

async function downloadListAsJSON(listName) {
  return appServiceIntegrations.downloadListAsJSON(listName);
}

async function downloadListAsPDF(listName) {
  return appServiceIntegrations.downloadListAsPDF(listName);
}

async function downloadListAsCSV(listName) {
  return appServiceIntegrations.downloadListAsCSV(listName);
}

async function updatePlaylist(listId, listData = null) {
  return appServiceIntegrations.updatePlaylist(listId, listData);
}

// API helper functions
export { apiCall };

// Load lists from server
async function loadLists() {
  return appListOperations.loadLists();
}

// Import list with full data support (track picks, summaries, metadata)
// @param {string} name - List name
// @param {Array} albums - Album array
// @param {Object|null} metadata - Optional metadata from export (year, groupId, groupName)
// @returns {string} - The created list ID
async function importList(name, albums, metadata = null) {
  return appListOperations.importList(name, albums, metadata);
}

// Save list to server
// @param {string} listId - List ID
// @param {Array} data - Album array
// @param {number|null} year - Optional year for the list (required for new lists)
export async function saveList(listId, data, year = undefined, options = {}) {
  return appListOperations.saveList(listId, data, year, options);
}

// Select and display a list by ID
const getListSelectionModule = createLazyModule(() =>
  createListSelection({
    getLockedYears,
    getListSaveState: appListOperations.getListSaveState,
    waitForListSaves: appListOperations.waitForListSaves,
    setCurrentListId,
    setCurrentRecommendationsYear,
    getCurrentListId,
    getRealtimeSyncModuleInstance,
    getLists,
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
    clearCommunitySelection: communityViewer.clearSelection,
    showToast,
    logger: console,
  })
);

export async function selectList(listId, options = {}) {
  releaseMonths.clearSelection();
  aotyView.clearSelection();
  if (getCurrentListId()) getAlbumDisplayModule().deactivate();
  return getListSelectionModule().selectList(listId, options);
}

const appAlbumNavigation = createAppAlbumNavigation({
  getLists,
  getListData,
  getCurrentListId,
  selectList,
  focusAlbum: albumDeepLinkFlash.flash,
});

// ============ RECOMMENDATIONS MODULE BRIDGE ============

export function selectRecommendations(year) {
  releaseMonths.clearSelection();
  aotyView.clearSelection();
  // Invalidate pending batches and lock checks before the container changes hands.
  if (getCurrentListId()) getAlbumDisplayModule().deactivate();
  communityViewer.clearSelection();
  return getRecommendationsModule().selectRecommendations(year);
}

const { refreshLockedYearStatus, applyLockedYearStatus } =
  createYearLockStatusRefresh({
    invalidateLockedYearsCache,
    getListMetadata,
    getCurrentListId,
    isListLocked,
    getSortingModule,
    showYearLockUI,
    clearYearLockUI,
    onLocksChanged: () => getListNavModule().refreshYearLockMarks(),
  });

onYearLocksLoaded((years, previous, schedules, nextLockInMs) => {
  lockCountdown.setSchedules(schedules, nextLockInMs);
  if (previous && years.join() !== previous.join())
    void applyLockedYearStatus();
});

// Debounced save function (factory from utils/save-optimizer.js)
const debouncedSaveList = createDebouncedSave({ saveList, showToast });

registerAppWindowGlobals({
  selectList,
  openAlbum: appAlbumNavigation.openAlbum,
  getCurrentListId,
  setCurrentListId,
});

// Page-level actions triggered from markup (data-app-action) and modules.
defineAppAction(APP_ACTIONS.TOGGLE_MOBILE_MENU, () => mobileDrawer.toggle());
defineAppAction(APP_ACTIONS.CREATE_LIST, () =>
  getListCrudModule().openCreateList()
);
defineAppAction(APP_ACTIONS.CREATE_COLLECTION, () =>
  getListCrudModule().openCreateCollection()
);
defineAppAction(APP_ACTIONS.IMPORT_LIST, () => openImportFilePicker());
installAppActionDelegation();
mobileDrawer.initializeSwipeToClose();

// Sidebar list markup differs between the mobile drawer and the desktop
// sidebar, so rebuild it when the viewport crosses the breakpoint.
onViewportChange(() => updateListNav());

registerListActions({
  saveList,
  getListSaveState: appListOperations.getListSaveState,
  selectList,
  displayAlbums,
  selectRecommendations,
});

function panelLoadError(name) {
  return (error) => {
    console.error(`Failed to open ${name}`, error);
    showToast(`Failed to open ${name} - try refreshing the page`, 'error');
  };
}

function initializeSettingsDrawer() {
  definePanelAction(
    APP_ACTIONS.OPEN_SETTINGS,
    async () => {
      const { createSettingsDrawer } =
        await import('./modules/settings-drawer.js');
      const drawer = createSettingsDrawer({
        showToast,
        showConfirmation,
        apiCall,
        refreshLockedYearStatus,
        onYearLocksLoaded,
        refreshCommunityLists,
        refreshAotyYears,
      });
      drawer.initialize();
      return (target, element) =>
        drawer.openDrawer(element?.dataset.settingsTarget ?? target);
    },
    panelLoadError('settings')
  );
}

function initAboutModal() {
  definePanelAction(
    APP_ACTIONS.OPEN_ABOUT,
    async () => {
      const { initAboutModal: createAbout } =
        await import('./modules/about-modal.js');
      return createAbout();
    },
    panelLoadError('About')
  );
}

createAppBootstrap({
  logger: console,
  convertFlashToToast,
  initColumnConfig,
  loadLists,
  refreshGroupsAndLists,
  initializeSettingsDrawer,
  initAboutModal,
  initializeSidebarCollapse,
  cleanupLegacyListCache,
  hydrateSidebarFromCachedNames,
  getLists,
  updateListNav,
  initializeContextMenu,
  initializeAlbumContextMenu,
  getRecommendationsModule,
  getListCrudModule,
  initializeImportConflictHandling,
  initializeRealtimeSync,
  initializeFileImportHandlers,
  checkListSetupStatus,
  showToast,
  importAddAlbumModal: () => import('./modules/add-album-modal.js'),
}).initialize();

// Desktop cross-list album search (header box -> jump to the matched album).
createAlbumSearch({
  apiCall,
  selectList,
  getCurrentListId,
  getListData,
  logger: console,
}).initialize();

// Gothic header: the spyglass that opens that search box (after it, so the
// search's own Escape handling runs first).
createHeaderSearchToggle().initialize();

// Mobile cross-list album search (header morphs into a search bar -> jump).
createMobileAlbumSearch({
  apiCall,
  selectList,
  getCurrentListId,
  getListData,
  logger: console,
}).initialize();

registerBeforeUnloadListSaver(getCurrentListId);
