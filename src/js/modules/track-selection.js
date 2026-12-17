/**
 * Track Selection Module
 *
 * Owns the track picker (desktop popover / mobile sheet) and the track
 * helpers shared with album display (getTrackName, getTrackLength,
 * fetchTracksForAlbum).
 *
 * @param {Object} deps - External dependencies
 * @returns {Object} Public API
 */
import { createTrackPickService } from './track-pick-service.js';
import { fetchTracksForAlbum } from './track-loading.js';
import { createTrackPicker } from './track-picker/track-picker.js';

export function createTrackSelection(deps = {}) {
  const {
    apiCall,
    showToast,
    getListData,
    getCurrentListId,
    formatTrackTime,
    refreshAlbumDisplay = () => {},
    playSpecificTrack,
    getNowPlaying,
    createActionSheet,
    trackPickService = createTrackPickService({ apiCall }),
    trackPicker: injectedPicker = null,
  } = deps;

  // ============ PURE HELPERS ============

  /**
   * Extract track name from a track argument.
   * @param {string|Object} track - Track as string or object with .name
   * @returns {string} Track name
   */
  function getTrackName(track) {
    if (!track) return '';
    if (typeof track === 'string') return track;
    if (typeof track === 'object' && track.name) return track.name;
    return String(track);
  }

  /**
   * Get track length in milliseconds from a track object.
   * @param {string|Object} track - Track as string or object with .length
   * @returns {number|null} Track length in ms or null
   */
  function getTrackLength(track) {
    if (!track || typeof track !== 'object') return null;
    return track.length || null;
  }

  // ============ TRACK CELL DISPLAY ============

  /**
   * Re-render the album card after a track-pick mutation. Album display owns the
   * selected-track markup, preventing this immediate update from drifting from
   * the normal desktop and mobile card renderers.
   */
  function updateTrackCellDisplayDual() {
    refreshAlbumDisplay();
  }

  // ============ TRACK PICKER ============

  const trackPicker =
    injectedPicker ||
    createTrackPicker({
      trackPickService,
      getListData,
      getCurrentListId,
      fetchTracksForAlbum,
      formatTrackTime,
      getTrackLength,
      playSpecificTrack,
      getNowPlaying,
      onPicksChanged: updateTrackCellDisplayDual,
      showToast,
      createActionSheet,
    });

  /**
   * Open the picker for a list item of the current list.
   * @param {Object} options
   * @param {string} options.itemId - List item _id
   * @param {Element} [options.anchor] - Desktop anchor; mobile uses a sheet
   */
  function openTrackPicker({ itemId, anchor = null }) {
    if (!itemId) return;
    trackPicker.open({ listId: getCurrentListId(), itemId, anchor });
  }

  /**
   * Swap the I and II picks of a list item.
   * @param {string} itemId - List item _id
   */
  async function swapTrackPicks(itemId) {
    if (!itemId) return;
    try {
      await trackPickService.swapTrackPicks(itemId);
      updateTrackCellDisplayDual();
    } catch (error) {
      console.error('Error swapping track picks:', error);
      showToast('Error swapping track picks', 'error');
    }
  }

  // ============ PUBLIC API ============

  return {
    getTrackName,
    getTrackLength,
    fetchTracksForAlbum,
    openTrackPicker,
    closeTrackPicker: () => trackPicker.close(),
    swapTrackPicks,
    updateTrackCellDisplayDual,
  };
}
