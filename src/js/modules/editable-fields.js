/**
 * Editable Fields Module
 *
 * Gothic Precision opens a popover; Classic keeps the editor inside the cell.
 * Both use the same validation, writes and comment draft ownership.
 *
 * @module editable-fields
 */

import { escapeHtmlAttr } from '../utils/html-utils.js';
import { isGothicUi } from '../utils/ui-variant.js';
import { createFieldPopover } from './album-field-editor/popover.js';
import { createFieldService } from './album-field-editor/field-service.js';
import { EMPTY_FIELD_CLASS } from './album-display/empty-field.js';

/**
 * Factory function to create the editable fields module with injected dependencies
 *
 * @param {Object} deps - Dependencies
 * @param {Function} deps.getListData - Get album array for a list
 * @param {Function} deps.getCurrentList - Get current list name
 * @param {Function} deps.apiCall - Make API calls
 * @param {Function} deps.showToast - Show toast notification
 * @param {Function} deps.getAvailableCountries - Get available countries list
 * @param {Function} deps.getAvailableGenres - Get available genres list
 * @param {Function} deps.isTextTruncated - Check if text element is truncated
 * @returns {Object} Editable fields module API
 */
export function createEditableFields(deps = {}) {
  const {
    getListData,
    getCurrentList,
    apiCall,
    showToast,
    getAvailableCountries,
    getAvailableGenres,
    isTextTruncated,
    getListMetadata = () => null,
    isListLockedSync = () => false,
    refreshLockedYearStatus = () => {},
    attachEmojiAutocomplete = () => () => {},
  } = deps;
  const fields = createFieldService({
    apiCall,
    findItem,
    showToast,
    handleLockedError,
  });
  const popover = createFieldPopover({
    getCurrentList,
    getListData,
    attachEmojiAutocomplete,
  });

  /**
   * Advisory sync check: is the current list locked for editing?
   * Server remains authoritative via YEAR_LOCKED 403 responses.
   */
  function isCurrentListLocked() {
    const meta = getListMetadata(getCurrentList());
    if (!meta) return false;
    return isListLockedSync(meta.year, meta.isMain);
  }

  function notifyLocked() {
    const meta = getListMetadata(getCurrentList());
    const year = meta?.year;
    const msg = year
      ? `Year ${year} is locked — changes are not saved.`
      : 'This list is locked — changes are not saved.';
    showToast(msg, 'info');
  }

  /**
   * Translate a save error into an "informational" outcome when the server
   * reports the year is locked. Returns true if handled (caller should skip
   * the generic error toast and reconcile cached lock state).
   */
  function handleLockedError(error) {
    if (error?.code !== 'YEAR_LOCKED') return false;
    const msg = error.error || error.message || `Year ${error.year} is locked.`;
    showToast(`${msg} Changes were not saved.`, 'info');
    refreshLockedYearStatus();
    return true;
  }

  function findItem(listId, item) {
    return getListData(listId)?.find((entry) =>
      item._id ? entry._id === item._id : entry.album_id === item.album_id
    );
  }

  function editField(cell, index, field) {
    if (isCurrentListLocked()) return notifyLocked();
    if (cell.querySelector('input, textarea')) return;
    const listId = getCurrentList();
    const item = getListData(listId)?.[index];
    if (!item) return;
    if (field === 'comments' || field === 'comments_2') {
      const draft = fields.commentDraft(listId, item, field);
      if (draft.saving) return;
      if (isGothicUi()) return popover.open(cell, item, field, { draft });
      return editClassicComment(cell, listId, item, field, draft);
    }
    const choices =
      field === 'country' ? getAvailableCountries() : getAvailableGenres();
    const current = item[field] || '';
    const saver = (restore) =>
      fields.metadataSaver(listId, item, field, choices, restore);
    if (isGothicUi()) {
      return popover.open(cell, item, field, {
        current,
        choices,
        save: saver(),
      });
    }
    if (field === 'country') {
      return editClassicCountry(
        cell,
        `${listId}-${index}`,
        current,
        choices,
        saver
      );
    }
    return editClassicGenre(cell, field, current, choices, saver);
  }

  function editClassicCountry(
    countryDiv,
    id,
    currentCountry,
    availableCountries,
    saver
  ) {
    // Create input with datalist
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'inline-edit-input';
    input.value = currentCountry;
    input.placeholder = 'Type to search countries...';
    input.setAttribute('list', `country-list-${id}`);

    // Create datalist
    const datalist = document.createElement('datalist');
    datalist.id = `country-list-${id}`;

    // Add all available countries
    availableCountries.forEach((country) => {
      const option = document.createElement('option');
      option.value = country;
      datalist.appendChild(option);
    });

    // Store the original onclick handler
    const originalOnClick = countryDiv.onclick;
    countryDiv.onclick = null; // Temporarily remove click handler

    // Replace content with input and datalist
    countryDiv.innerHTML = '';
    countryDiv.appendChild(input);
    countryDiv.appendChild(datalist);
    input.focus();
    input.select();

    // Create handleClickOutside function so we can reference it for removal
    let handleClickOutside;

    const restoreDisplay = (valueToDisplay) => {
      // Remove the click outside listener if it exists
      if (handleClickOutside) {
        document.removeEventListener('click', handleClickOutside);
        handleClickOutside = null;
      }

      // Show placeholder if empty
      const displayValue = valueToDisplay || 'Country';
      const displayClass = valueToDisplay ? 'text-gray-300' : EMPTY_FIELD_CLASS;

      countryDiv.innerHTML = `<span class="album-cell-text ${displayClass} truncate cursor-pointer hover:text-gray-100">${escapeHtmlAttr(displayValue)}</span>`;

      // Restore the original click handler
      countryDiv.onclick = originalOnClick;
    };

    const saveCountry = saver(restoreDisplay);

    // Handle input change (when selecting from datalist)
    input.addEventListener('change', (e) => {
      saveCountry(e.target.value);
    });

    // Handle blur (when clicking away)
    input.addEventListener('blur', () => {
      saveCountry(input.value);
    });

    // Handle keyboard
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveCountry(input.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        saveCountry(currentCountry);
      }
    });

    // Define handleClickOutside
    handleClickOutside = (e) => {
      if (!countryDiv.contains(e.target)) {
        saveCountry(input.value);
      }
    };

    // Small delay to prevent immediate trigger
    setTimeout(() => {
      document.addEventListener('click', handleClickOutside);
    }, 100);
  }

  function editClassicGenre(
    genreDiv,
    genreField,
    currentGenre,
    availableGenres,
    saver
  ) {
    // Track highlighted index for keyboard navigation
    let highlightedIndex = -1;
    let isDropdownOpen = false;

    // Remove any orphaned genre dropdown stranded in <body> by a previous edit
    // (the dropdown is portaled to <body>, so a mid-edit list rebuild could
    // leave one behind).
    document
      .querySelectorAll('body > .genre-edit-dropdown')
      .forEach((el) => el.remove());

    // Create input (stays inside the genre cell)
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'inline-edit-input';
    input.value = currentGenre;
    input.placeholder = `Search ${genreField === 'genre_1' ? 'primary' : 'secondary'} genre...`;
    input.autocomplete = 'off';

    // Create dropdown list.
    // The dropdown is portaled to <body> with position:fixed rather than nested
    // in the cell, because the genre cell carries `opacity: 0.7` (which renders
    // the dropdown translucent and traps its z-index in a stacking context) and
    // #albumContainer has `overflow-y: auto` (which clips anything spilling out
    // of a row). Positioning is computed from the input's bounding rect. This
    // mirrors the column-toggle dropdown pattern in album-display.js.
    const dropdown = document.createElement('div');
    dropdown.className =
      'genre-edit-dropdown fixed bg-gray-800 border border-gray-700 rounded-sm shadow-lg max-h-48 overflow-y-auto';
    dropdown.style.display = 'none';
    dropdown.style.zIndex = '1001';
    // Clicking inside the dropdown (option, scrollbar, padding) must not blur the
    // input or steal focus, so the edit session survives until we decide.
    dropdown.addEventListener('mousedown', (e) => e.preventDefault());

    /** Anchor the fixed dropdown to the input, flipping above when needed. */
    const positionDropdown = () => {
      const rect = input.getBoundingClientRect();
      dropdown.style.left = `${rect.left}px`;
      dropdown.style.width = `${rect.width}px`;
      // Measure after width/content are applied so the flip check is accurate.
      const dropdownHeight = dropdown.offsetHeight;
      const spaceBelow = window.innerHeight - rect.bottom;
      if (spaceBelow < dropdownHeight + 8 && rect.top > spaceBelow) {
        dropdown.style.top = `${rect.top - dropdownHeight - 4}px`;
      } else {
        dropdown.style.top = `${rect.bottom + 4}px`;
      }
    };

    // Keep the dropdown glued to the input while the list/window scrolls.
    // Capture phase is required: #albumContainer's scroll doesn't bubble.
    const handleReposition = () => {
      // Self-heal if a list rebuild detached the input mid-edit.
      if (!input.isConnected) {
        teardownDropdown();
        return;
      }
      if (dropdown.style.display !== 'none') positionDropdown();
    };

    /** Remove the portaled dropdown and its global listeners. Idempotent. */
    const teardownDropdown = () => {
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
      dropdown.remove();
    };

    // Store the original onclick handler
    const originalOnClick = genreDiv.onclick;
    genreDiv.onclick = null; // Temporarily remove click handler

    // Create handleClickOutside function so we can reference it for removal
    let handleClickOutside;

    const restoreDisplay = (valueToDisplay) => {
      // Tear down the portaled dropdown and its scroll/resize listeners
      teardownDropdown();
      // Remove the click outside listener if it exists
      if (handleClickOutside) {
        document.removeEventListener('click', handleClickOutside);
        handleClickOutside = null;
      }

      // Determine what to display based on value and field
      let displayValue;
      let displayClass;

      if (genreField === 'genre_1') {
        // For Genre 1: show placeholder if empty
        displayValue = valueToDisplay || 'Genre 1';
        displayClass = valueToDisplay ? 'text-gray-300' : EMPTY_FIELD_CLASS;
      } else {
        // For Genre 2: show placeholder if empty, but treat 'Genre 2' and '-' as empty
        if (
          !valueToDisplay ||
          valueToDisplay === 'Genre 2' ||
          valueToDisplay === '-'
        ) {
          displayValue = 'Genre 2';
          displayClass = EMPTY_FIELD_CLASS;
        } else {
          displayValue = valueToDisplay;
          displayClass = 'text-gray-400';
        }
      }

      genreDiv.innerHTML = `<span class="album-cell-text ${displayClass} truncate cursor-pointer hover:text-gray-100">${escapeHtmlAttr(displayValue)}</span>`;

      // Restore the original click handler
      genreDiv.onclick = originalOnClick;
    };

    const saveGenre = saver(restoreDisplay);

    /**
     * Render the dropdown with filtered/sorted options
     * Matches appear at top (highlighted), non-matches below (dimmed)
     */
    const renderDropdown = (searchTerm) => {
      const term = searchTerm.toLowerCase().trim();
      dropdown.innerHTML = '';

      // Add "Clear" option at top if there's a current value
      if (currentGenre || input.value) {
        const clearOption = document.createElement('div');
        clearOption.className =
          'px-2 py-1.5 text-sm cursor-pointer text-faint hover:bg-gray-700 hover:text-gray-300 border-b border-gray-700 italic';
        clearOption.textContent = 'Clear selection';
        clearOption.dataset.value = '';
        clearOption.dataset.index = '0';
        dropdown.appendChild(clearOption);
      }

      // Separate matches and non-matches
      const matches = [];
      const nonMatches = [];

      availableGenres.forEach((genre) => {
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
      const clearOptionOffset = currentGenre || input.value ? 1 : 0;

      allOptions.forEach((item, idx) => {
        // Add separator between matches and non-matches
        if (!separatorAdded && !item.isMatch && matches.length > 0 && term) {
          const separator = document.createElement('div');
          separator.className =
            'px-2 py-1 text-xs text-faint bg-gray-900 border-t border-gray-700';
          separator.textContent = 'Other genres';
          dropdown.appendChild(separator);
          separatorAdded = true;
        }

        const option = document.createElement('div');
        option.dataset.value = item.genre;
        option.dataset.index = String(idx + clearOptionOffset);

        // Highlight matching text in the genre name
        let displayText = escapeHtmlAttr(item.genre);
        if (term && item.isMatch) {
          const matchIndex = item.genre.toLowerCase().indexOf(term);
          if (matchIndex !== -1) {
            const before = item.genre.slice(0, matchIndex);
            const match = item.genre.slice(
              matchIndex,
              matchIndex + term.length
            );
            const after = item.genre.slice(matchIndex + term.length);
            displayText = `${escapeHtmlAttr(before)}<span class="text-green-400 font-medium">${escapeHtmlAttr(match)}</span>${escapeHtmlAttr(after)}`;
          }
        }

        // Style based on match status
        if (item.isMatch) {
          option.className =
            'px-2 py-1.5 text-sm cursor-pointer text-gray-300 hover:bg-gray-700';
        } else {
          option.className =
            'px-2 py-1.5 text-sm cursor-pointer text-faint hover:bg-gray-700 hover:text-gray-400';
        }

        // Mark current selection
        if (item.genre === currentGenre) {
          option.className += ' bg-gray-700/50';
          displayText += ' <span class="text-green-500 text-xs ml-1">●</span>';
        }

        option.innerHTML = displayText;
        dropdown.appendChild(option);
      });

      // Reset highlight
      highlightedIndex = -1;
      updateHighlight();
    };

    /**
     * Update visual highlight for keyboard navigation
     */
    const updateHighlight = () => {
      const options = dropdown.querySelectorAll('[data-value]');
      options.forEach((opt, idx) => {
        if (idx === highlightedIndex) {
          opt.classList.add('bg-gray-600');
          opt.scrollIntoView({ block: 'nearest' });
        } else {
          opt.classList.remove('bg-gray-600');
        }
      });
    };

    /**
     * Get total number of selectable options
     */
    const getOptionCount = () => {
      return dropdown.querySelectorAll('[data-value]').length;
    };

    /**
     * Get value at highlighted index
     */
    const getHighlightedValue = () => {
      const options = dropdown.querySelectorAll('[data-value]');
      if (highlightedIndex >= 0 && highlightedIndex < options.length) {
        return options[highlightedIndex].dataset.value;
      }
      return null;
    };

    const showDropdown = () => {
      if (!isDropdownOpen) {
        dropdown.style.display = 'block';
        isDropdownOpen = true;
        renderDropdown(input.value);
        positionDropdown();
      }
    };

    const hideDropdown = () => {
      dropdown.style.display = 'none';
      isDropdownOpen = false;
      highlightedIndex = -1;
    };

    // Event: Input changes - filter dropdown
    input.addEventListener('input', () => {
      showDropdown();
      renderDropdown(input.value);
    });

    // Event: Focus - show dropdown
    input.addEventListener('focus', () => {
      showDropdown();
    });

    // Event: Click on dropdown option
    dropdown.addEventListener('click', (e) => {
      const option = e.target.closest('[data-value]');
      if (option) {
        e.stopPropagation(); // Prevent event from bubbling to document
        const value = option.dataset.value;
        input.value = value;
        hideDropdown(); // Close dropdown immediately on selection
        // saveGenre will call restoreDisplay() which replaces the entire content
        saveGenre(value);
      }
    });

    // Event: Keyboard navigation
    input.addEventListener('keydown', (e) => {
      const optionCount = getOptionCount();

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (!isDropdownOpen) {
          showDropdown();
        } else {
          highlightedIndex = Math.min(highlightedIndex + 1, optionCount - 1);
          updateHighlight();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (isDropdownOpen) {
          highlightedIndex = Math.max(highlightedIndex - 1, 0);
          updateHighlight();
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (isDropdownOpen && highlightedIndex >= 0) {
          const value = getHighlightedValue();
          if (value !== null) {
            input.value = value;
            hideDropdown(); // Close dropdown immediately on selection
            // saveGenre will call restoreDisplay() which replaces the entire content
            saveGenre(value);
          }
        } else {
          // Save current input value
          hideDropdown(); // Close dropdown before saving
          saveGenre(input.value);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (isDropdownOpen) {
          hideDropdown();
        } else {
          saveGenre(currentGenre);
        }
      } else if (e.key === 'Tab') {
        // Allow tab to save and move focus
        hideDropdown();
        saveGenre(input.value);
      }
    });

    // Define handleClickOutside. The dropdown now lives in <body>, so it must be
    // excluded explicitly (a click on it is no longer "inside" the cell).
    handleClickOutside = (e) => {
      if (!genreDiv.contains(e.target) && !dropdown.contains(e.target)) {
        hideDropdown();
        saveGenre(input.value);
      }
    };

    // Assemble and render: the input stays in the cell; the dropdown is portaled
    // to <body> and positioned on demand.
    genreDiv.innerHTML = '';
    genreDiv.appendChild(input);
    document.body.appendChild(dropdown);
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    input.focus();
    input.select();

    // Small delay to prevent immediate trigger
    setTimeout(() => {
      document.addEventListener('click', handleClickOutside);
    }, 100);
  }

  function editClassicComment(
    commentDiv,
    currentList,
    originalItem,
    field,
    draft
  ) {
    const secondary = field === 'comments_2';
    const textClass = secondary ? 'comment-2-text' : 'comment-text';
    const placeholder = secondary ? 'Comment 2' : 'Comment';
    let closed = false;

    // Create textarea
    const textarea = document.createElement('textarea');
    textarea.className = 'inline-edit-textarea';
    textarea.value = draft.value;
    textarea.rows = 2;
    textarea.addEventListener('input', () => {
      draft.update(textarea.value);
    });
    let detachEmojiAutocomplete = () => {};
    const teardownCommentEditor = () => {
      closed = true;
      draft.discard();
      detachEmojiAutocomplete();
      detachEmojiAutocomplete = () => {};
    };

    // Replace div content with textarea
    commentDiv.innerHTML = '';
    commentDiv.appendChild(textarea);
    detachEmojiAutocomplete = attachEmojiAutocomplete(textarea);
    textarea.focus();
    textarea.select();

    function restoreDisplay() {
      teardownCommentEditor();
      const value = findItem(currentList, originalItem)?.[field] || '';
      const displayClass = value ? 'text-gray-300' : EMPTY_FIELD_CLASS;
      commentDiv.innerHTML = `<span class="album-cell-text ${displayClass} line-clamp-2 cursor-pointer hover:text-gray-100 ${textClass}">${escapeHtmlAttr(value || placeholder)}</span>`;
      commentDiv.onclick = () => {
        if (getCurrentList() !== currentList) return;
        const index = getListData(currentList)?.indexOf(
          findItem(currentList, originalItem)
        );
        if (index >= 0) editField(commentDiv, index, field);
      };
      const text = commentDiv.querySelector(`.${textClass}`);
      if (value)
        setTimeout(() => {
          if (text?.isConnected && isTextTruncated(text))
            text.setAttribute('data-comment', value);
        }, 0);
    }

    // Save on blur or enter
    const saveComment = async () => {
      if (draft.saving || closed) return;
      textarea.readOnly = true;
      if (await draft.save()) {
        restoreDisplay();
      } else {
        textarea.readOnly = false;
        textarea.focus();
      }
    };

    textarea.addEventListener('blur', saveComment);
    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        void saveComment();
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!draft.saving) restoreDisplay();
      }
    });
  }

  return {
    makeCountryEditable: (cell, index) => editField(cell, index, 'country'),
    makeGenreEditable: (cell, index, field) => editField(cell, index, field),
    makeCommentEditable: (cell, index) => editField(cell, index, 'comments'),
    makeComment2Editable: (cell, index) => editField(cell, index, 'comments_2'),
  };
}
