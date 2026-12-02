/**
 * Mobile UI Module
 *
 * Handles mobile-specific UI components including bottom sheets, action menus,
 * and full-screen edit forms. Uses dependency injection for testability.
 *
 * @module mobile-ui
 */

import {
  normalizeDateForInput,
  formatDateForStorage,
} from '../utils/date-utils.js';
import { escapeHtmlAttr as escapeHtml } from '../utils/html-utils.js';
import { showCoverImage } from './cover-preview.js';
import { summarySourceLabel } from './summary-source.js';
import { createActionSheet } from './ui-factories.js';
import { createModal, destroyModalForElement } from './modal-factory.js';
import { createTransferHelpers } from './album-transfer.js';
import { fetchSpotifyDevices } from '../utils/playback-service.js';
import { createMobileAlbumActions } from './mobile-ui/album-actions.js';
import { createTrackPickService } from './track-pick-service.js';
import { createAlbumIdentityFinder } from '../utils/album-identity.js';
import { createListMenuActions } from './list-menu-shared.js';
import { createMobileListMenus } from './mobile-ui/list-menus.js';
import { createAlbumEditSession } from './album-edit-session.js';
import { stateEvents } from './state-events.js';
import { patchAlbumCopies } from './app-state.js';
import { markListUnsaved } from './unsaved-lists.js';
import { resolveTrackTitle } from '../utils/track-reference.js';

/**
 * Factory function to create the mobile UI module with injected dependencies
 *
 * @param {Object} deps - Dependencies
 * @param {Function} deps.getListData - Get album array for a list
 * @param {Function} deps.getListMetadata - Get metadata for a list
 * @param {Function} deps.getCurrentList - Get current list name
 * @param {Function} deps.getLists - Get all lists
 * @param {Function} deps.setListData - Set list data in cache
 * @param {Function} deps.saveList - Save list to server
 * @param {Function} deps.selectList - Select a list
 * @param {Function} deps.showToast - Show toast notification
 * @param {Function} deps.showConfirmation - Show confirmation dialog
 * @param {Function} deps.apiCall - Make API call
 * @param {Function} deps.displayAlbums - Display albums in container
 * @param {Function} deps.updateListNav - Update list navigation
 * @param {Function} deps.fetchTracksForAlbum - Fetch tracks for an album
 * @param {Function} deps.playAlbum - Play album by index
 * @param {Function} deps.playAlbumOnDeviceMobile - Play album on specific Spotify device
 * @param {Function} deps.openRenameModal - Open rename modal
 * @param {Function} deps.downloadListAsJSON - Download list as JSON
 * @param {Function} deps.downloadListAsPDF - Download list as PDF
 * @param {Function} deps.downloadListAsCSV - Download list as CSV
 * @param {Function} deps.updatePlaylist - Update playlist on music service
 * @param {Function} deps.toggleMainStatus - Toggle main status
 * @param {Function} deps.getDeviceIcon - Get icon for device type
 * @param {Function} deps.getAvailableCountries - Get available countries list
 * @param {Function} deps.getAvailableGenres - Get available genres list
 * @param {Function} deps.setCurrentContextAlbum - Set current context album index
 * @param {Function} deps.removeContextAlbum - Run the context menu remove flow
 * @param {Function} deps.getSortedGroups - Get groups sorted by sort_order
 * @param {Function} deps.refreshGroupsAndLists - Refresh groups and lists after changes
 * @param {Function} deps.isViewingRecommendations - Check if currently viewing recommendations
 * @param {Function} deps.recommendAlbum - Shared recommendation flow (reasoning modal + API)
 * @param {Function} deps.openRenameCategoryModal - Open category rename modal
 * @param {Function} deps.setCurrentList - Set the selected list (cleared on delete)
 * @param {Function} deps.clearSnapshotFromStorage - Clear local list snapshot cache
 * @param {Function} deps.getCurrentUser - Get authenticated frontend user
 * @returns {Object} Mobile UI module API
 */
export function createMobileUI(deps = {}) {
  const {
    getListData,
    getListMetadata,
    getCurrentList,
    getLists,
    setListData,
    saveList,
    selectList,
    showToast,
    showConfirmation,
    apiCall,
    displayAlbums,
    updateListNav,
    fetchTracksForAlbum,
    getTrackName,
    getTrackLength,
    formatTrackTime,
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
    setCurrentContextAlbum,
    removeContextAlbum = () => {},
    getSortedGroups,
    refreshGroupsAndLists,
    isViewingRecommendations,
    recommendAlbum,
    openRenameCategoryModal,
    setCurrentList,
    clearSnapshotFromStorage,
    getCurrentUser = () => window.currentUser || {},
    attachEmojiAutocomplete = () => () => {},
    showDisqualificationReasonModal,
    refreshLockedYearStatus = () => {},
  } = deps;
  const trackPickService = createTrackPickService({ apiCall });
  const findAlbumByIdentity = createAlbumIdentityFinder({
    getCurrentList,
    getListData,
  });
  const listMenuActions = createListMenuActions({
    getListData,
    getLists,
    getListMetadata,
    getCurrentList,
    setCurrentList,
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
    logger: console,
  });

  // Create transfer helpers (move/copy with confirmation dialogs)
  const {
    moveAlbumToList,
    copyAlbumToList,
    showMoveConfirmation,
    showCopyConfirmation,
  } = createTransferHelpers(
    {
      getCurrentList,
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
      getCurrentList,
      getListMetadata,
    }
  );

  const {
    showMobileAlbumMenu,
    showMobileMoveToListSheet,
    showMobileCopyToListSheet,
  } = createMobileAlbumActions({
    createActionSheet,
    apiCall,
    fetchSpotifyDevices,
    getCurrentList,
    getListData,
    getLists,
    getListMetadata,
    showToast,
    getDeviceIcon,
    playAlbumOnDeviceMobile,
    isViewingRecommendations,
    recommendAlbum,
    showMoveConfirmation,
    showCopyConfirmation,
    getLockedYears: deps.getLockedYears,
    isYearLockedSync: deps.isYearLockedSync,
    refreshLockedYearStatus,
    onEditAlbum: showMobileEditFormSafe,
    onPlayAlbum: playAlbumSafe,
    onRemoveAlbum: removeAlbumSafe,
    setListData,
    displayAlbums,
    showDisqualificationReasonModal,
    getCurrentUser,
  });

  const { showMobileListMenu, showMobileCategoryMenu } = createMobileListMenus({
    createActionSheet,
    getLists,
    getListMetadata,
    getSortedGroups,
    getCurrentUser,
    listMenuActions,
    showConfirmation,
    apiCall,
    refreshGroupsAndLists,
    updateListNav,
    showToast,
    openRenameCategoryModal,
  });

  /**
   * Initialize a searchable genre select component
   * Features: search/filter with highlight, matches float to top, non-matches dimmed but visible
   * @param {string} containerId - ID of the container element
   * @param {string[]} options - Array of genre options
   * @param {string} initialValue - Initial selected value
   * @param {string} placeholder - Placeholder text when no value selected
   */
  function initSearchableGenreSelect(
    containerId,
    options,
    initialValue,
    placeholder
  ) {
    const container = document.getElementById(containerId);
    if (!container) return;

    let currentValue = initialValue || '';

    // Create the button that shows current selection
    const button = document.createElement('button');
    button.type = 'button';
    button.className =
      'w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-lg text-left focus:outline-hidden focus:border-gray-500 transition duration-200 flex items-center justify-between';
    button.innerHTML = `
      <span class="genre-select-text ${currentValue ? 'text-white' : 'text-gray-500'}">${escapeHtml(currentValue || placeholder)}</span>
      <svg class="w-5 h-5 text-gray-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path>
      </svg>
    `;

    // Create hidden input for form value
    const hiddenInput = document.createElement('input');
    hiddenInput.type = 'hidden';
    hiddenInput.id = containerId.replace('Container', '');
    hiddenInput.value = currentValue;

    // Transparent full-screen click-catcher: closes the dropdown on an outside
    // click without dimming the page (so it behaves like a native <select>).
    const overlay = document.createElement('div');
    overlay.className = 'fixed inset-0 z-[60] hidden';
    overlay.style.display = 'none';

    // Compact popover anchored beneath the trigger (positioned on open).
    // Native-select look: no title bar, just a search field + options list.
    const panel = document.createElement('div');
    panel.className =
      'fixed z-[61] bg-gray-800 border border-gray-700 rounded-lg shadow-2xl flex flex-col overflow-hidden';
    panel.innerHTML = `
      <div class="p-2 border-b border-gray-700 shrink-0">
        <input type="text" class="genre-search-input w-full px-3 py-2 bg-gray-900 border border-gray-600 rounded-md text-white placeholder-gray-500 text-sm focus:outline-hidden focus:border-gray-500" placeholder="Search genres...">
      </div>
      <div class="genre-options-list flex-1 min-h-0 overflow-y-auto overscroll-contain"></div>
    `;

    const searchInput = panel.querySelector('.genre-search-input');
    const optionsList = panel.querySelector('.genre-options-list');

    /**
     * Render options list with filtering and highlighting
     */
    const renderOptions = (searchTerm = '') => {
      const term = searchTerm.toLowerCase().trim();
      optionsList.innerHTML = '';

      // Add "Clear" option if there's a current value
      if (currentValue) {
        const clearItem = document.createElement('div');
        clearItem.className =
          'px-4 py-3 text-gray-500 border-b border-gray-700 cursor-pointer active:bg-gray-700 italic';
        clearItem.textContent = 'Clear selection';
        clearItem.onclick = () => {
          currentValue = '';
          hiddenInput.value = '';
          button.querySelector('.genre-select-text').textContent = placeholder;
          button.querySelector('.genre-select-text').className =
            'genre-select-text text-gray-500';
          closeDropdown();
        };
        optionsList.appendChild(clearItem);
      }

      // Separate matches and non-matches
      const matches = [];
      const nonMatches = [];

      options.forEach((genre) => {
        const lowerGenre = genre.toLowerCase();
        if (term === '' || lowerGenre.includes(term)) {
          matches.push({ genre, isMatch: true });
        } else {
          nonMatches.push({ genre, isMatch: false });
        }
      });

      // Sort matches: exact matches first, then starts-with, then contains
      if (term) {
        matches.sort((a, b) => {
          const aLower = a.genre.toLowerCase();
          const bLower = b.genre.toLowerCase();
          const aExact = aLower === term;
          const bExact = bLower === term;
          const aStarts = aLower.startsWith(term);
          const bStarts = bLower.startsWith(term);

          if (aExact && !bExact) return -1;
          if (!aExact && bExact) return 1;
          if (aStarts && !bStarts) return -1;
          if (!aStarts && bStarts) return 1;
          return a.genre.localeCompare(b.genre);
        });
      }

      // Combine: matches first, then non-matches
      const allOptions = [...matches, ...nonMatches];

      // Add separator if we have both matches and non-matches
      let separatorAdded = false;

      allOptions.forEach((item) => {
        // Add separator between matches and non-matches
        if (!separatorAdded && !item.isMatch && matches.length > 0 && term) {
          const separator = document.createElement('div');
          separator.className =
            'px-4 py-2 text-xs text-gray-600 bg-gray-900 border-t border-gray-700';
          separator.textContent = 'Other genres';
          optionsList.appendChild(separator);
          separatorAdded = true;
        }

        const optionItem = document.createElement('div');
        optionItem.className = item.isMatch
          ? 'px-4 py-3 cursor-pointer active:bg-gray-600'
          : 'px-4 py-3 cursor-pointer active:bg-gray-600 text-gray-600';

        // Highlight matching text
        let displayText = escapeHtml(item.genre);
        if (term && item.isMatch) {
          const matchIndex = item.genre.toLowerCase().indexOf(term);
          if (matchIndex !== -1) {
            const before = item.genre.slice(0, matchIndex);
            const match = item.genre.slice(
              matchIndex,
              matchIndex + term.length
            );
            const after = item.genre.slice(matchIndex + term.length);
            displayText = `${escapeHtml(before)}<span class="text-green-400 font-medium">${escapeHtml(match)}</span>${escapeHtml(after)}`;
          }
        }

        // Mark current selection
        if (item.genre === currentValue) {
          optionItem.className += ' bg-gray-700/50';
          displayText +=
            ' <span class="text-green-500 text-sm ml-2">&#x2713;</span>';
        }

        optionItem.innerHTML = `<span class="${item.isMatch ? 'text-white' : ''}">${displayText}</span>`;

        optionItem.onclick = () => {
          currentValue = item.genre;
          hiddenInput.value = item.genre;
          button.querySelector('.genre-select-text').textContent = item.genre;
          button.querySelector('.genre-select-text').className =
            'genre-select-text text-white';
          closeDropdown();
        };

        optionsList.appendChild(optionItem);
      });
    };

    const openDropdown = () => {
      overlay.style.display = 'block';

      // Anchor the popover to the trigger, matching its width; flip above when
      // there isn't enough room below.
      const rect = button.getBoundingClientRect();
      const gap = 4;
      const cap = 320;
      const spaceBelow = window.innerHeight - rect.bottom - gap;
      const spaceAbove = rect.top - gap;
      panel.style.left = `${rect.left}px`;
      panel.style.width = `${rect.width}px`;
      if (spaceBelow >= cap || spaceBelow >= spaceAbove) {
        panel.style.top = `${rect.bottom + gap}px`;
        panel.style.bottom = 'auto';
        panel.style.maxHeight = `${Math.min(cap, spaceBelow)}px`;
      } else {
        panel.style.top = 'auto';
        panel.style.bottom = `${window.innerHeight - rect.top + gap}px`;
        panel.style.maxHeight = `${Math.min(cap, spaceAbove)}px`;
      }

      document.body.appendChild(panel);
      searchInput.value = '';
      renderOptions();
      // Focus the search field (small delay so mobile keyboards behave)
      setTimeout(() => searchInput.focus(), 50);
    };

    const closeDropdown = () => {
      overlay.style.display = 'none';
      if (panel.parentNode) {
        panel.parentNode.removeChild(panel);
      }
    };

    // Event handlers
    button.onclick = (e) => {
      e.preventDefault();
      openDropdown();
    };

    overlay.onclick = () => closeDropdown();

    searchInput.addEventListener('input', (e) => {
      renderOptions(e.target.value);
    });

    // Keyboard support
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeDropdown();
      }
    });

    // Assemble
    container.appendChild(button);
    container.appendChild(hiddenInput);
    document.body.appendChild(overlay);

    // Store value getter on container for external access
    container.getValue = () => currentValue;
  }

  /**
   * Show mobile edit form for an album
   * @param {number} index - Album index in list
   */
  function showMobileEditForm(index) {
    const currentList = getCurrentList();
    const albumsForEdit = getListData(currentList);

    if (!currentList || !albumsForEdit) {
      showToast('No list selected', 'error');
      return;
    }

    if (isNaN(index) || index < 0 || index >= albumsForEdit.length) {
      showToast('Invalid album selected', 'error');
      return;
    }

    const album = albumsForEdit[index];
    if (!album) {
      showToast('Album not found', 'error');
      return;
    }
    const editSession = createAlbumEditSession({
      album,
      listId: currentList,
      getListData,
      setListData,
      apiCall,
      trackPickService,
    });
    let unsubscribeTracks = () => {};
    const draftOwner = { draft: true };
    const refreshOwner = () => {
      if (getCurrentList() === currentList)
        displayAlbums(getListData(currentList));
    };

    const originalReleaseDate = album.release_date || '';
    const inputReleaseDate = originalReleaseDate
      ? normalizeDateForInput(originalReleaseDate) || ''
      : '';

    // Remove any existing edit modals first
    const existingModals = document.querySelectorAll('.mobile-edit-modal');
    existingModals.forEach((modal) => destroyModalForElement(modal));

    const availableCountries = getAvailableCountries();
    const availableGenres = getAvailableGenres();

    // Create the edit modal
    const editModal = document.createElement('div');
    editModal.className = 'mobile-edit-modal fixed inset-0 modal-layer';
    editModal.innerHTML = `
      <!-- Backdrop: desktop only; on mobile the panel is a full-screen sheet -->
      <div class="hidden lg:block absolute inset-0 modal-overlay" data-backdrop></div>
      <!-- Panel -->
      <div class="relative bg-gray-900 flex flex-col overflow-hidden w-full h-full pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] lg:h-auto lg:max-w-2xl lg:max-h-[85vh] lg:mx-auto lg:mt-20 lg:mb-8 lg:rounded-lg lg:shadow-2xl">
      <!-- Header -->
      <div class="flex items-center justify-between p-4 border-b border-gray-800 shrink-0">
        <button data-close-editor aria-label="Close album editor" class="p-2 -m-2 text-gray-400 hover:text-white">
          <i class="fas fa-times text-xl" aria-hidden="true"></i>
        </button>
        <h3 class="text-lg font-semibold text-white flex-1 text-center px-4">Edit Album</h3>
        <button id="mobileEditSaveBtn" class="text-red-500 font-semibold whitespace-nowrap">Save</button>
      </div>
      
      <!-- Form Content -->
      <div class="flex-1 overflow-y-auto overflow-x-hidden -webkit-overflow-scrolling-touch">
        <form id="mobileEditForm" class="p-4 space-y-4 max-w-full">
          <!-- Album Cover - Editable -->
          <div class="w-full">
            <label class="block text-gray-400 text-sm mb-2">Cover Art</label>
            <div class="flex items-start gap-4">
              <div id="editCoverPreview" class="w-24 h-24 bg-gray-800 rounded-lg flex items-center justify-center border border-gray-700 shrink-0 overflow-hidden">
                <i class="fas fa-image text-2xl text-gray-600"></i>
              </div>
              <div class="flex-1">
                <input 
                  type="file" 
                  id="editCoverArt" 
                  accept="image/*"
                  class="hidden"
                >
                <button 
                  type="button"
                  id="editCoverBtn"
                  class="w-full px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-lg transition duration-200"
                >
                  <i class="fas fa-camera mr-2"></i>${album.cover_image ? 'Change Image' : 'Add Image'}
                </button>
                <p class="text-xs text-gray-500 mt-1">Max 5MB</p>
              </div>
            </div>
          </div>
          
          <!-- Artist Name -->
          <div class="w-full">
            <label class="block text-gray-400 text-sm mb-2">Artist</label>
            <input 
              type="text" 
              id="editArtist" 
               value="${escapeHtml(album.artist)}"
              class="w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-hidden focus:border-gray-500 transition duration-200"
              placeholder="Artist name"
            >
          </div>
          
          <!-- Album Title -->
          <div class="w-full">
            <label class="block text-gray-400 text-sm mb-2">Album</label>
            <input 
              type="text" 
              id="editAlbum" 
               value="${escapeHtml(album.album)}"
              class="w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-hidden focus:border-gray-500 transition duration-200"
              placeholder="Album title"
            >
          </div>
          
          <!-- Release Date -->
          <div class="w-full">
            <label class="block text-gray-400 text-sm mb-2">Release Date</label>
            <input
              type="date"
              id="editReleaseDate"
              value="${escapeHtml(inputReleaseDate)}"
              class="w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-hidden focus:border-gray-500 transition duration-200"
              style="display: block; width: 100%; min-height: 48px; -webkit-appearance: none;"
            >
            ${!album.release_date ? '<p class="text-xs text-gray-500 mt-1">No date set - defaulting to today</p>' : ''}
          </div>
          
          <!-- Country - Native Select -->
          <div class="w-full">
            <label class="block text-gray-400 text-sm mb-2">Country</label>
            <div class="relative">
              <select 
                id="editCountry" 
                class="w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-lg text-white focus:outline-hidden focus:border-gray-500 transition duration-200 appearance-none pr-10"
              >
                <option value="">Select a country...</option>
                ${availableCountries
                  .map(
                    (country) =>
                      `<option value="${escapeHtml(country)}" ${country === album.country ? 'selected' : ''}>${escapeHtml(country)}</option>`
                  )
                  .join('')}
              </select>
              <div class="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none">
                <svg class="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path>
                </svg>
              </div>
            </div>
          </div>
          
          <!-- Genre 1 - Searchable Select -->
          <div class="w-full">
            <label class="block text-gray-400 text-sm mb-2">Primary Genre</label>
            <div id="editGenre1Container" class="searchable-genre-select" data-value="${escapeHtml(album.genre_1)}" data-placeholder="Select a genre..."></div>
          </div>
          
          <!-- Genre 2 - Searchable Select -->
          <div class="w-full">
            <label class="block text-gray-400 text-sm mb-2">Secondary Genre</label>
            <div id="editGenre2Container" class="searchable-genre-select" data-value="${album.genre_2 !== 'Genre 2' && album.genre_2 !== '-' ? escapeHtml(album.genre_2) : ''}" data-placeholder="None (optional)"></div>
          </div>
          
          <!-- Comments -->
          <div class="w-full">
            <label class="block text-gray-400 text-sm mb-2">Comments</label>
            <textarea
              id="editComments"
              rows="3"
              class="w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-hidden focus:border-gray-500 transition duration-200 resize-none"
              placeholder="Add your notes..."
            >${escapeHtml(album.comments)}</textarea>
          </div>

          <!-- Comments 2 -->
          <div class="w-full">
            <label class="block text-gray-400 text-sm mb-2">Comments 2</label>
            <textarea
              id="editComments2"
              rows="3"
              class="w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-hidden focus:border-gray-500 transition duration-200 resize-none"
              placeholder="Add your notes..."
            >${escapeHtml(album.comments_2)}</textarea>
          </div>

          <!-- Track Selection (Dual: Primary + Secondary) -->
          <div class="w-full" id="trackPickWrapper">
            <div class="flex items-center justify-between">
              <label class="block text-gray-400 text-sm mb-2">Track Selection</label>
              <div class="flex gap-3"><button type="button" id="clearTrackPicksBtn" class="text-xs text-red-500 hover:underline">Clear all</button><button type="button" id="fetchTracksBtn" class="text-xs text-red-500 hover:underline">Get</button></div>
            </div>
            <div class="text-xs text-gray-500 mb-2">Click once = secondary (<span class="font-[Georgia,serif] font-semibold text-green-400">II</span>) | Click again = primary (<span class="font-[Georgia,serif] font-semibold text-green-400">I</span>)</div>
            <div id="trackPickContainer" data-list-item-id="${escapeHtml(album._id)}">
            ${
              Array.isArray(album.tracks) && album.tracks.length > 0
                ? `
              <ul class="space-y-2">
                ${album.tracks
                  .map((t) => {
                    const trackName = getTrackName(t);
                    const trackLength = formatTrackTime(getTrackLength(t));
                    const isPrimary = trackName === (album.primary_track || '');
                    const isSecondary =
                      trackName === (album.secondary_track || '');
                    const indicator = `<span class="track-pick-indicator inline-block w-4 text-center mr-1 text-2xs font-semibold font-[Georgia,serif] text-green-400">${isPrimary ? 'I' : isSecondary ? 'II' : ''}</span>`;
                    const bgClass =
                      isPrimary || isSecondary ? 'bg-gray-700/30' : '';
                    return `
                  <li class="flex items-center space-x-2 p-1.5 rounded ${bgClass} track-pick-item cursor-pointer active:bg-gray-700/50" 
                      data-track="${escapeHtml(trackName)}"
                      data-is-primary="${isPrimary}"
                      data-is-secondary="${isSecondary}">
                    ${indicator}
                    <span class="text-gray-300 flex-1 min-w-0 truncate">${escapeHtml(trackName)}</span>
                    ${trackLength ? `<span class="text-gray-500 text-xs shrink-0">${trackLength}</span>` : ''}
                  </li>`;
                  })
                  .join('')}
              </ul>
            `
                : `
              <input type="number" id="editTrackPickNumber" value="${/^#?\d+$/.test(album.primary_track || '') ? album.primary_track.replace(/^#/, '') : ''}"
                     class="w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-hidden focus:border-gray-500 transition duration-200"
                     placeholder="Enter track number (primary)">
            `
            }
            </div>
          </div>

          <!-- Spacer for bottom padding -->
          <div class="h-4"></div>
        </form>
      </div>
      </div>
    `;

    const coverSrc = album.cover_image
      ? `data:image/${album.cover_image_format || 'PNG'};base64,${album.cover_image}`
      : album.cover_image_url;
    showCoverImage(
      editModal.querySelector('#editCoverPreview'),
      coverSrc,
      album.album || '',
      'w-full h-full object-cover'
    );
    document.body.appendChild(editModal);
    let manualTrackChanged = false;
    let manualTrackValue = '';
    editModal.addEventListener('input', (event) => {
      if (event.target.id === 'editTrackPickNumber') {
        manualTrackChanged = true;
        manualTrackValue = event.target.value.trim()
          ? `#${event.target.value.trim()}`
          : '';
      }
    });
    editModal.addEventListener('input', () =>
      markListUnsaved(currentList, true, draftOwner)
    );
    editModal.addEventListener('change', () =>
      markListUnsaved(currentList, true, draftOwner)
    );
    const emojiAutocompleteTeardowns = [];
    const teardownEmojiAutocompletes = () => {
      while (emojiAutocompleteTeardowns.length > 0) {
        const teardown = emojiAutocompleteTeardowns.pop();
        teardown();
      }
    };

    // Backdrop (desktop-only [data-backdrop]), close button, Escape and scroll
    // lock via the shared controller. On close, remove the modal and reset
    // scroll. The panel is a full-screen sheet on mobile with no backdrop to
    // click, which is intended.
    const editController = createModal({
      element: editModal,
      backdrop: editModal.querySelector('[data-backdrop]'),
      closeButton: editModal.querySelector('[data-close-editor]'),
      label: 'Edit album',
      onClose: () => {
        unsubscribeTracks();
        markListUnsaved(currentList, false, draftOwner);
        teardownEmojiAutocompletes();
        editModal.remove();
        window.scrollTo(0, 0);
        document.body.scrollTop = 0;
      },
    });
    const closeEditor = () => editController.close();
    editController.open();

    ['editComments', 'editComments2'].forEach((id) => {
      const textarea = document.getElementById(id);
      if (textarea) {
        emojiAutocompleteTeardowns.push(attachEmojiAutocomplete(textarea));
      }
    });

    // Cover art editing state
    let pendingCoverData = null; // { base64: string, format: string }

    // Cover art button click handler
    const editCoverBtn = document.getElementById('editCoverBtn');
    const editCoverInput = document.getElementById('editCoverArt');
    const editCoverPreview = document.getElementById('editCoverPreview');

    if (editCoverBtn && editCoverInput) {
      editCoverBtn.addEventListener('click', () => {
        editCoverInput.click();
      });

      editCoverInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;

        // Validate file size (5MB max)
        if (file.size > 5 * 1024 * 1024) {
          showToast('Image file size must be less than 5MB', 'error');
          e.target.value = '';
          return;
        }

        // Validate file type
        if (!file.type.startsWith('image/')) {
          showToast('Please select a valid image file', 'error');
          e.target.value = '';
          return;
        }

        // Read and preview the file
        const reader = new FileReader();
        reader.onload = function (event) {
          // Show preview immediately
          if (editCoverPreview) {
            showCoverImage(
              editCoverPreview,
              event.target.result,
              'Cover preview',
              'w-full h-full object-cover'
            );
          }

          // Process and resize to 512x512
          const img = new Image();
          img.onload = function () {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');

            // Calculate dimensions to maintain aspect ratio (fit inside 512x512)
            let width = img.width;
            let height = img.height;
            const maxSize = 512;

            if (width > height) {
              if (width > maxSize) {
                height = (height * maxSize) / width;
                width = maxSize;
              }
            } else {
              if (height > maxSize) {
                width = (width * maxSize) / height;
                height = maxSize;
              }
            }

            canvas.width = width;
            canvas.height = height;
            ctx.drawImage(img, 0, 0, width, height);

            // Convert to base64 JPEG
            const resizedDataUrl = canvas.toDataURL('image/jpeg', 0.85);
            pendingCoverData = {
              base64: resizedDataUrl.split(',')[1],
              format: 'JPEG',
            };

            // Update button text
            if (editCoverBtn) {
              editCoverBtn.innerHTML =
                '<i class="fas fa-check mr-2"></i>Image Selected';
            }
          };

          img.onerror = function () {
            showToast('Error processing image', 'error');
          };

          img.src = event.target.result;
        };

        reader.onerror = function () {
          showToast('Error reading image file', 'error');
        };

        reader.readAsDataURL(file);
      });
    }

    // Initialize searchable genre selects
    initSearchableGenreSelect(
      'editGenre1Container',
      availableGenres,
      album.genre_1 || '',
      'Select a genre...'
    );
    initSearchableGenreSelect(
      'editGenre2Container',
      availableGenres,
      album.genre_2 && album.genre_2 !== 'Genre 2' && album.genre_2 !== '-'
        ? album.genre_2
        : '',
      'None (optional)'
    );

    const trackPickContainer = document.getElementById('trackPickContainer');

    // Track current selections (will be synced with server)
    let currentPrimaryTrack = album.primary_track || '';
    let currentSecondaryTrack = album.secondary_track || '';
    unsubscribeTracks = stateEvents.subscribe(
      [`item:${album._id}`, `list:${currentList}`],
      () => {
        const current = editSession.findItem();
        if (!current) return;
        currentPrimaryTrack = current.primary_track || '';
        currentSecondaryTrack = current.secondary_track || '';
        const numberInput = editModal.querySelector('#editTrackPickNumber');
        if (numberInput && !manualTrackChanged)
          numberInput.value = /^#?\d+$/.test(currentPrimaryTrack)
            ? currentPrimaryTrack.replace(/^#/, '')
            : '';
        updateTrackPickUI();
      }
    );

    function updateTrackPickUI() {
      if (!trackPickContainer) return;
      const items = trackPickContainer.querySelectorAll('.track-pick-item');
      items.forEach((item) => {
        const trackName = item.dataset.track;
        const tracks = editSession.findItem()?.tracks || album.tracks;
        const isPrimary =
          trackName ===
          resolveTrackTitle(
            manualTrackChanged ? manualTrackValue : currentPrimaryTrack,
            tracks
          );
        const isSecondary =
          trackName === resolveTrackTitle(currentSecondaryTrack, tracks);

        // Update data attributes
        item.dataset.isPrimary = isPrimary;
        item.dataset.isSecondary = isSecondary;

        // Update visual appearance
        item.classList.remove('bg-yellow-900/20', 'bg-gray-700/30');
        if (isPrimary || isSecondary) {
          item.classList.add('bg-gray-700/30');
        }

        // Update indicator content. The slot is always rendered, so swapping
        // the text keeps the track name from shifting when selection changes.
        const indicator = item.querySelector('.track-pick-indicator');
        if (indicator) {
          indicator.textContent = isPrimary ? 'I' : isSecondary ? 'II' : '';
        }
      });
    }

    function setupTrackPickItems() {
      if (!trackPickContainer) return;
      const items = trackPickContainer.querySelectorAll('.track-pick-item');
      items.forEach((item) => {
        item.onclick = async () => {
          const trackName = item.dataset.track;
          const listItemId = trackPickContainer.dataset.listItemId;

          if (!listItemId) {
            showToast('Cannot save - missing list item ID', 'error');
            return;
          }

          try {
            const result = await trackPickService.updateTrackPick(
              listItemId,
              trackName,
              () => ({
                primaryTrack: currentPrimaryTrack,
                secondaryTrack: currentSecondaryTrack,
              })
            );
            currentPrimaryTrack = result.primaryTrack;
            currentSecondaryTrack = result.secondaryTrack;
            manualTrackChanged = false;

            // Update UI immediately
            updateTrackPickUI();

            // Update local album data for save
            const latest = getListData(currentList);
            setListData(
              currentList,
              latest.map((entry) =>
                entry._id === listItemId
                  ? {
                      ...entry,
                      primary_track: currentPrimaryTrack,
                      secondary_track: currentSecondaryTrack,
                    }
                  : entry
              ),
              false
            );
            refreshOwner();
          } catch (err) {
            console.error('Track pick error:', err);
            showToast('Error updating track selection', 'error');
          }
        };
      });
    }

    // Fetch track list when button is clicked
    const fetchBtn = document.getElementById('fetchTracksBtn');
    setupTrackPickItems();
    updateTrackPickUI();
    document.getElementById('clearTrackPicksBtn').onclick = async () => {
      try {
        const current = editSession.findItem();
        if (!current?._id) throw new Error('Album is no longer available');
        const picks = await trackPickService.clearTrackPicks(current._id);
        currentPrimaryTrack = picks.primaryTrack;
        currentSecondaryTrack = picks.secondaryTrack;
        const numberInput = document.getElementById('editTrackPickNumber');
        if (numberInput) numberInput.value = '';
        manualTrackChanged = false;
        updateTrackPickUI();
        refreshOwner();
      } catch (error) {
        showToast(error.message || 'Unable to clear picks', 'error');
      }
    };

    if (fetchBtn) {
      fetchBtn.onclick = async () => {
        if (!album.album_id) return;
        fetchBtn.textContent = '...';
        fetchBtn.disabled = true;
        try {
          const tracks = await fetchTracksForAlbum(album);
          album.tracks = tracks;
          patchAlbumCopies(album.album_id, { tracks });
          refreshOwner();
          if (!editModal.isConnected) return;
          if (trackPickContainer) {
            trackPickContainer.innerHTML =
              tracks.length > 0
                ? `<ul class="space-y-2">${tracks
                    .map((t) => {
                      const trackName = getTrackName(t);
                      const trackLength = formatTrackTime(getTrackLength(t));
                      const isPrimary = trackName === currentPrimaryTrack;
                      const isSecondary = trackName === currentSecondaryTrack;
                      const indicator = `<span class="track-pick-indicator inline-block w-4 text-center mr-1 text-2xs font-semibold font-[Georgia,serif] text-green-400">${isPrimary ? 'I' : isSecondary ? 'II' : ''}</span>`;
                      const bgClass =
                        isPrimary || isSecondary ? 'bg-gray-700/30' : '';
                      return `
                  <li class="flex items-center space-x-2 p-1.5 rounded ${bgClass} track-pick-item cursor-pointer active:bg-gray-700/50" 
                      data-track="${escapeHtml(trackName)}"
                      data-is-primary="${isPrimary}"
                      data-is-secondary="${isSecondary}">
                    ${indicator}
                    <span class="text-gray-300 flex-1 min-w-0 truncate">${escapeHtml(trackName)}</span>
                    ${trackLength ? `<span class="text-gray-500 text-xs shrink-0">${trackLength}</span>` : ''}
                  </li>`;
                    })
                    .join('')}</ul>`
                : `<input type="number" id="editTrackPickNumber" value="${/^#?\d+$/.test(currentPrimaryTrack || '') ? currentPrimaryTrack.replace(/^#/, '') : ''}"
                     class="w-full px-4 py-3 bg-gray-800 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-hidden focus:border-gray-500 transition duration-200"
                     placeholder="Enter track number (primary)">`;
            setupTrackPickItems();
            updateTrackPickUI();
          }
          showToast('Tracks loaded');
        } catch (err) {
          console.error('Track fetch error:', err);
          showToast('Error fetching tracks', 'error');
        } finally {
          fetchBtn.textContent = 'Get';
          fetchBtn.disabled = false;
        }
      };
    }

    // Handle save
    document.getElementById('mobileEditSaveBtn').onclick = async function () {
      const newDateValue = document.getElementById('editReleaseDate').value;
      const normalizedOriginal = normalizeDateForInput(originalReleaseDate);
      const finalReleaseDate =
        originalReleaseDate && newDateValue === normalizedOriginal
          ? originalReleaseDate
          : formatDateForStorage(newDateValue);

      const values = {
        artist: document.getElementById('editArtist').value.trim(),
        album: document.getElementById('editAlbum').value.trim(),
        release_date: finalReleaseDate,
        country: document.getElementById('editCountry').value,
        genre_1: document.getElementById('editGenre1').value,
        genre_2: document.getElementById('editGenre2').value,
        ...(manualTrackChanged ? { primary_track: manualTrackValue } : {}),
        comments: document.getElementById('editComments').value.trim(),
        comments_2: document.getElementById('editComments2').value.trim(),
      };

      if (!values.artist || !values.album) {
        showToast('Artist and Album are required', 'error');
        return;
      }

      this.disabled = true;
      this.textContent = 'Saving…';
      try {
        await editSession.save(values, pendingCoverData);
        refreshOwner();
        closeEditor();
        showToast('Album updated successfully');
      } catch (error) {
        console.error('Error saving album:', error);
        showToast(
          error.message || 'Some changes could not be saved. Retry to finish.',
          'error'
        );
      } finally {
        this.disabled = false;
        this.textContent = 'Save';
      }
    };

    setTimeout(() => {
      editModal.querySelector('#editArtist')?.focus();
    }, 100);
  }

  /**
   * Safe wrapper for mobile edit form that uses album identity
   * @param {string} albumId - Album identity string
   */
  function showMobileEditFormSafe(albumId) {
    const result = findAlbumByIdentity(albumId);
    if (!result) {
      showToast('Album not found - it may have been moved or removed', 'error');
      return;
    }
    showMobileEditForm(result.index);
  }

  /**
   * Safe wrapper for play album that uses album identity
   * @param {string} albumId - Album identity string
   */
  function playAlbumSafe(albumId) {
    const result = findAlbumByIdentity(albumId);
    if (!result) {
      showToast('Album not found - it may have been moved or removed', 'error');
      return;
    }
    playAlbum(result.index);
  }

  /**
   * Safe wrapper for remove album that uses album identity
   * @param {string} albumId - Album identity string
   */
  function removeAlbumSafe(albumId) {
    const result = findAlbumByIdentity(albumId);
    if (!result) {
      showToast('Album not found - it may have been moved or removed', 'error');
      return;
    }

    // Same remove flow as the desktop context menu, for this album
    setCurrentContextAlbum(result.index);
    removeContextAlbum();
  }

  /**
   * Show mobile summary modal
   * @param {string} summary - Album summary text
   * @param {string} albumName - Album name
   * @param {string} artist - Artist name
   */
  function showMobileSummarySheet(summary, albumName, artist, albumId, source) {
    if (!summary) {
      showToast('No summary available', 'error');
      return;
    }

    // Remove any existing modals first
    const existingModals = document.querySelectorAll('.mobile-edit-modal');
    existingModals.forEach((modal) => destroyModalForElement(modal));

    // Hide FAB when modal is shown
    const fab = document.getElementById('addAlbumFAB');
    if (fab) {
      fab.style.display = 'none';
    }

    const summaryModal = document.createElement('div');
    summaryModal.className =
      'fixed inset-0 modal-layer flex items-center justify-center p-4 safe-area-modal';
    summaryModal.innerHTML = `
      <!-- Backdrop -->
      <div class="absolute inset-0 modal-overlay" data-backdrop></div>
      
      <!-- Modal Content -->
      <div class="relative bg-gray-900 rounded-lg shadow-2xl flex flex-col w-full max-w-lg max-h-[85vh] overflow-hidden">
        <!-- Header -->
        <div class="flex items-center justify-between p-4 border-b border-gray-800 shrink-0">
          <button data-close-summary aria-label="Close summary" class="p-2 -m-2 text-gray-400 hover:text-white active:text-white">
            <i class="fas fa-times text-xl" aria-hidden="true"></i>
          </button>
          <div class="flex-1 text-center px-4">
            <div class="flex items-center justify-center gap-2 mb-1">
              <i class="fas fa-book-open"></i>
              <h3 class="text-lg font-semibold text-white truncate">${escapeHtml(albumName)}</h3>
            </div>
            <p class="text-sm text-gray-400 truncate">${escapeHtml(artist)}</p>
          </div>
          <div class="w-10"></div>
        </div>
        
        <!-- Summary Content -->
        <div class="flex-1 overflow-y-auto overflow-x-hidden -webkit-overflow-scrolling-touch p-4">
          <div data-summary-content class="text-sm text-gray-300 leading-relaxed whitespace-pre-wrap">${escapeHtml(summary)}</div>
          <div data-summary-source class="mt-2 text-xs text-gray-400">${source ? `Source: ${escapeHtml(summarySourceLabel(source))}` : ''}</div>
        </div>
      </div>
    `;
    document.body.appendChild(summaryModal);
    const unsubscribe = stateEvents.subscribe(`album:${albumId}`, () => {
      const album = Object.values(getLists())
        .flatMap((list) => list._data || [])
        .find((item) => item.album_id === albumId);
      if (!album) return;
      summaryModal.querySelector('[data-summary-content]').textContent =
        album.summary || 'No summary available';
      summaryModal.querySelector('h3').textContent = album.album || '';
      summaryModal.querySelector('p').textContent = album.artist || '';
      const updatedSource = summarySourceLabel(
        album.summary_source || album.summarySource
      );
      summaryModal.querySelector('[data-summary-source]').textContent =
        updatedSource ? `Source: ${updatedSource}` : '';
    });

    // Backdrop, close button, Escape and scroll lock via the shared controller;
    // restore the FAB on close.
    const summaryController = createModal({
      element: summaryModal,
      backdrop: summaryModal.querySelector('[data-backdrop]'),
      closeButton: summaryModal.querySelector('[data-close-summary]'),
      label: 'Album summary',
      onClose: () => {
        unsubscribe();
        summaryModal.remove();
        const fabElement = document.getElementById('addAlbumFAB');
        if (fabElement && getCurrentList()) {
          fabElement.style.display = 'flex';
        }
      },
    });
    summaryController.open();
  }

  // Return public API
  return {
    findAlbumByIdentity,
    showMobileAlbumMenu,
    showMobileMoveToListSheet,
    showMobileCopyToListSheet,
    showMobileListMenu,
    showMobileCategoryMenu,
    showMobileEditForm,
    showMobileEditFormSafe,
    playAlbumSafe,
    removeAlbumSafe,
    moveAlbumToList,
    copyAlbumToList,
    showMoveConfirmation,
    showCopyConfirmation,
    showMobileSummarySheet,
  };
}
