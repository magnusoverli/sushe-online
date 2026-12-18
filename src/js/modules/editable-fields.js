/**
 * Editable Fields Module
 *
 * @module editable-fields
 */

import { createFieldPopover } from './album-field-editor/popover.js';
import { createFieldService } from './album-field-editor/field-service.js';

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
    const listId = getCurrentList();
    const item = getListData(listId)?.[index];
    if (!item) return;
    if (field === 'comments' || field === 'comments_2') {
      const draft = fields.commentDraft(listId, item, field);
      if (draft.saving) return;
      return popover.open(cell, item, field, { draft });
    }
    const choices =
      field === 'country' ? getAvailableCountries() : getAvailableGenres();
    return popover.open(cell, item, field, {
      current: item[field] || '',
      choices,
      save: fields.metadataSaver(listId, item, field, choices),
    });
  }

  return {
    makeCountryEditable: (cell, index) => editField(cell, index, 'country'),
    makeGenreEditable: (cell, index, field) => editField(cell, index, field),
    makeCommentEditable: (cell, index) => editField(cell, index, 'comments'),
    makeComment2Editable: (cell, index) => editField(cell, index, 'comments_2'),
  };
}
