/**
 * Pure rules for the two track picks of a list item. The desktop popover and
 * the mobile sheet both go through these, so they always behave the same.
 *
 * - Pressing a slot's button puts the track in that slot; only that slot
 *   changes. A track already in the other slot moves, leaving that slot empty.
 * - Pressing the button of the slot the track already holds clears it.
 * - Either slot may be empty on its own (a II without an I is allowed).
 * - Swapping is a separate, explicit action.
 */
import { resolveTrackTitle } from '../../../utils/track-reference.mjs';

export const TRACK_PICK_SLOTS = Object.freeze(['primary', 'secondary']);

const PICK_KEYS = Object.freeze({
  primary: 'primaryTrack',
  secondary: 'secondaryTrack',
});

function otherSlot(slot) {
  return slot === 'primary' ? 'secondary' : 'primary';
}

/**
 * The track title each slot points at. Picks can be stored as a title or as a
 * "#N" position, so compare resolved titles rather than raw identifiers.
 * @param {{primaryTrack?: string, secondaryTrack?: string}} picks
 * @param {Array} [tracks]
 * @returns {{primary: string, secondary: string}}
 */
export function resolvePickTitles(picks = {}, tracks = []) {
  return {
    primary: resolveTrackTitle(picks.primaryTrack || '', tracks),
    secondary: resolveTrackTitle(picks.secondaryTrack || '', tracks),
  };
}

/**
 * @param {{primaryTrack?: string, secondaryTrack?: string}} picks
 * @param {string} trackName - Title of the track whose slot button was pressed
 * @param {'primary'|'secondary'} slot
 * @param {Array} [tracks]
 * @returns {{primaryTrack: string, secondaryTrack: string}}
 */
export function applyTrackPick(picks = {}, trackName, slot, tracks = []) {
  if (!TRACK_PICK_SLOTS.includes(slot)) {
    throw new Error(`Unknown track pick slot: ${slot}`);
  }
  const next = {
    primaryTrack: picks.primaryTrack || '',
    secondaryTrack: picks.secondaryTrack || '',
  };
  if (!trackName) return next;
  const titles = resolvePickTitles(next, tracks);
  if (titles[slot] === trackName) {
    next[PICK_KEYS[slot]] = '';
    return next;
  }
  const other = otherSlot(slot);
  if (titles[other] === trackName) next[PICK_KEYS[other]] = '';
  next[PICK_KEYS[slot]] = trackName;
  return next;
}

/**
 * @param {{primaryTrack?: string, secondaryTrack?: string}} picks
 * @returns {{primaryTrack: string, secondaryTrack: string}}
 */
export function swapTrackPicks(picks = {}) {
  return {
    primaryTrack: picks.secondaryTrack || '',
    secondaryTrack: picks.primaryTrack || '',
  };
}

/**
 * @param {'primary'|'secondary'} slot
 * @returns {string} The roman numeral shown for the slot
 */
export function trackPickLabel(slot) {
  return slot === 'primary' ? 'I' : 'II';
}
