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
import { buildDialog, mountDialog } from './dialog-mount.js';
import { dialogEyebrow } from '../../../utils/dialog-shell.mjs';
import { createTransferHelpers } from './album-transfer.js';
import { fetchSpotifyDevices } from '../utils/playback-service.js';
import { createMobileAlbumActions } from './mobile-ui/album-actions.js';
import { renderTrackPickSummary } from './track-picker/track-picker-view.js';
import { createAlbumIdentityFinder } from '../utils/album-identity.js';
import { createListMenuActions } from './list-menu-shared.js';
import { createMobileListMenus } from './mobile-ui/list-menus.js';
import { createAlbumEditSession } from './album-edit-session.js';
import { stateEvents } from './state-events.js';
import { getCurrentUser as getAppCurrentUser } from './app-state.js';
import { markListUnsaved } from './unsaved-lists.js';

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
 * @param {Function} deps.openTrackPicker - Open the track picker for a list item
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
 * @param {Function} deps.runAlbumAction - Run an album action shared with the desktop context menu
 * @param {Function} deps.getSortedGroups - Get groups sorted by sort_order
 * @param {Function} deps.refreshGroupsAndLists - Refresh groups and lists after changes
 * @param {Function} deps.isViewingRecommendations - Check if currently viewing recommendations
 * @param {Function} deps.openRenameCategoryModal - Open category rename modal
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
    openTrackPicker = () => {},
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
    runAlbumAction,
    getSortedGroups,
    refreshGroupsAndLists,
    isViewingRecommendations,
    openRenameCategoryModal,
    clearSnapshotFromStorage,
    getCurrentUser = () => getAppCurrentUser() || {},
    attachEmojiAutocomplete = () => () => {},
  } = deps;
  const findAlbumByIdentity = createAlbumIdentityFinder({
    getCurrentList,
    getListData,
  });
  const listMenuActions = createListMenuActions({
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
    fetchSpotifyDevices,
    getCurrentList,
    getListData,
    getLists,
    getListMetadata,
    showToast,
    getDeviceIcon,
    playAlbumOnDeviceMobile,
    isViewingRecommendations,
    showMoveConfirmation,
    showCopyConfirmation,
    getLockedYears: deps.getLockedYears,
    isYearLockedSync: deps.isYearLockedSync,
    onPlayAlbum: playAlbumSafe,
    runAlbumAction,
    openTrackPicker,
    getCurrentUser,
  });

  const { showMobileListMenu, showMobileCategoryMenu } = createMobileListMenus({
    createActionSheet,
    getLockedYears: deps.getLockedYears,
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
      <span class="genre-select-text ${currentValue ? 'text-white' : 'text-faint'}">${escapeHtml(currentValue || placeholder)}</span>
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
        <input type="text" class="genre-search-input w-full px-3 py-2 bg-gray-900 border border-gray-600 rounded-md text-white placeholder-placeholder text-sm focus:outline-hidden focus:border-gray-500" placeholder="Search genres...">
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
          'px-4 py-3 text-faint border-b border-gray-700 cursor-pointer active:bg-gray-700 italic';
        clearItem.textContent = 'Clear selection';
        clearItem.onclick = () => {
          currentValue = '';
          hiddenInput.value = '';
          button.querySelector('.genre-select-text').textContent = placeholder;
          button.querySelector('.genre-select-text').className =
            'genre-select-text text-faint';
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
            'px-4 py-2 text-xs text-faint bg-gray-900 border-t border-gray-700';
          separator.textContent = 'Other genres';
          optionsList.appendChild(separator);
          separatorAdded = true;
        }

        const optionItem = document.createElement('div');
        optionItem.className = item.isMatch
          ? 'px-4 py-3 cursor-pointer active:bg-gray-600'
          : 'px-4 py-3 cursor-pointer active:bg-gray-600 text-faint';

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

    // Create the edit modal: a fixed-height dialog from lg up, a full-screen
    // sheet below.
    const editModal = buildDialog({
      id: 'albumEditModal',
      size: 'lg',
      overlayClass: 'mobile-edit-modal',
      eyebrow: dialogEyebrow('Edit album', escapeHtml(album.artist)),
      title: escapeHtml(album.album || 'Album'),
      closeLabel: 'Close album editor',
      body: `
        <form id="mobileEditForm" class="dialog-form">
          <!-- Album Cover - Editable -->
          <div class="dialog-field">
            <span class="form-label">Cover art</span>
            <div class="flex items-start gap-4">
              <div id="editCoverPreview" class="w-24 h-24 bg-gray-800 rounded-lg flex items-center justify-center border border-gray-700 shrink-0 overflow-hidden">
                <i class="fas fa-image text-2xl text-ornament"></i>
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
                  class="dialog-choice"
                >
                  <i class="fas fa-camera mr-2"></i>${album.cover_image ? 'Change Image' : 'Add Image'}
                </button>
                <p class="dialog-hint-text mt-2">Max 5MB</p>
              </div>
            </div>
          </div>
          
          <!-- Artist Name -->
          <div class="dialog-field">
            <label class="form-label" for="editArtist">Artist</label>
            <input 
              type="text" 
              id="editArtist" 
               value="${escapeHtml(album.artist)}"
              class="form-input-lg"
              placeholder="Artist name"
            >
          </div>
          
          <!-- Album Title -->
          <div class="dialog-field">
            <label class="form-label" for="editAlbum">Album</label>
            <input 
              type="text" 
              id="editAlbum" 
               value="${escapeHtml(album.album)}"
              class="form-input-lg"
              placeholder="Album title"
            >
          </div>
          
          <!-- Release Date -->
          <div class="dialog-field">
            <label class="form-label" for="editReleaseDate">Release date</label>
            <input
              type="date"
              id="editReleaseDate"
              value="${escapeHtml(inputReleaseDate)}"
              class="form-input-lg"
              style="display: block; width: 100%; min-height: 48px; -webkit-appearance: none;"
            >
            ${!album.release_date ? '<p class="dialog-hint-text">No date set - defaulting to today</p>' : ''}
          </div>
          
          <!-- Country - Native Select -->
          <div class="dialog-field">
            <label class="form-label" for="editCountry">Country</label>
            <div class="relative">
              <select 
                id="editCountry" 
                class="form-input-lg appearance-none pr-10"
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
          <div class="dialog-field">
            <span class="form-label">Primary genre</span>
            <div id="editGenre1Container" class="searchable-genre-select" data-value="${escapeHtml(album.genre_1)}" data-placeholder="Select a genre..."></div>
          </div>
          
          <!-- Genre 2 - Searchable Select -->
          <div class="dialog-field">
            <span class="form-label">Secondary genre</span>
            <div id="editGenre2Container" class="searchable-genre-select" data-value="${album.genre_2 !== 'Genre 2' && album.genre_2 !== '-' ? escapeHtml(album.genre_2) : ''}" data-placeholder="None (optional)"></div>
          </div>
          
          <!-- Comments -->
          <div class="dialog-field">
            <label class="form-label" for="editComments">Comments</label>
            <textarea
              id="editComments"
              rows="3"
              class="form-input-lg resize-none"
              placeholder="Add your notes..."
            >${escapeHtml(album.comments)}</textarea>
          </div>

          <!-- Comments 2 -->
          <div class="dialog-field">
            <label class="form-label" for="editComments2">Comments 2</label>
            <textarea
              id="editComments2"
              rows="3"
              class="form-input-lg resize-none"
              placeholder="Add your notes..."
            >${escapeHtml(album.comments_2)}</textarea>
          </div>

          <!-- Track picks: a summary that opens the shared track picker -->
          <div class="dialog-field" id="trackPickWrapper">
            <span class="form-label" id="editTrackPicksLabel">Track picks</span>
            <button type="button" id="editTrackPicksBtn" class="track-pick-summary" aria-describedby="editTrackPicksLabel">
              <span id="trackPickSummary" class="track-pick-summary-lines">${renderTrackPickSummary(album)}</span>
              <span class="track-pick-summary-action">Change</span>
            </button>
          </div>
        </form>
      `,
      footer: `
        <button type="button" class="btn-modal-cancel" data-dialog-close>Cancel</button>
        <button type="button" id="mobileEditSaveBtn" class="btn-primary">Save</button>
      `,
    });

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

    // Backdrop, the shell's close/back/cancel buttons, Escape and scroll lock
    // via the shared controller. On close, remove the modal and reset scroll.
    const editController = createModal({
      element: editModal,
      backdrop: editModal,
      dialog: editModal.querySelector('.dialog'),
      labelledBy: 'albumEditModalTitle',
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

    const trackPickSummary = editModal.querySelector('#trackPickSummary');
    unsubscribeTracks = stateEvents.subscribe(
      [`item:${album._id}`, `list:${currentList}`],
      () => {
        const current = editSession.findItem();
        if (current && trackPickSummary)
          trackPickSummary.innerHTML = renderTrackPickSummary(current);
      }
    );
    const trackPicksBtn = editModal.querySelector('#editTrackPicksBtn');
    trackPicksBtn?.addEventListener('click', () => {
      const current = editSession.findItem();
      if (current?._id)
        openTrackPicker({ itemId: current._id, anchor: trackPicksBtn });
    });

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

    const summaryModal = mountDialog({
      id: 'albumSummaryModal',
      size: 'md',
      eyebrow: dialogEyebrow(
        'Summary',
        escapeHtml(artist),
        'albumSummaryArtist'
      ),
      title: escapeHtml(albumName),
      closeLabel: 'Close summary',
      body: `
        <div data-summary-content class="dialog-text whitespace-pre-wrap">${escapeHtml(summary)}</div>
        <div data-summary-source class="dialog-hint-text">${source ? `Source: ${escapeHtml(summarySourceLabel(source))}` : ''}</div>
      `,
    });
    const unsubscribe = stateEvents.subscribe(`album:${albumId}`, () => {
      const album = Object.values(getLists())
        .flatMap((list) => list._data || [])
        .find((item) => item.album_id === albumId);
      if (!album) return;
      summaryModal.querySelector('[data-summary-content]').textContent =
        album.summary || 'No summary available';
      summaryModal.querySelector('.dialog-title').textContent =
        album.album || '';
      summaryModal.querySelector('#albumSummaryArtist').textContent =
        album.artist || '';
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
      backdrop: summaryModal,
      dialog: summaryModal.querySelector('.dialog'),
      labelledBy: 'albumSummaryModalTitle',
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
    moveAlbumToList,
    copyAlbumToList,
    showMoveConfirmation,
    showCopyConfirmation,
    showMobileSummarySheet,
  };
}
