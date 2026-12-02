/**
 * Row selection state transitions.
 *
 * Pure functions modelling the familiar file-manager selection gestures, so the
 * DOM module that wires them to clicks stays thin and the rules stay testable.
 *
 * State shape: { selected: Set<string>, anchor: string|null }
 *
 * @module row-selection
 */

/**
 * Create an empty selection state.
 * @returns {{ selected: Set<string>, anchor: null }}
 */
export function createEmptySelection() {
  return { selected: new Set(), anchor: null };
}

/**
 * Keys from anchorKey to targetKey inclusive, in list order (either direction).
 *
 * @param {string[]} orderedKeys - All keys in display order
 * @param {string} anchorKey - Where the range starts
 * @param {string} targetKey - Where the range ends
 * @returns {string[]} Keys in the range, or [] if either key is not in the list
 */
export function getRangeKeys(orderedKeys, anchorKey, targetKey) {
  const anchorIndex = orderedKeys.indexOf(anchorKey);
  const targetIndex = orderedKeys.indexOf(targetKey);
  if (anchorIndex < 0 || targetIndex < 0) return [];

  const start = Math.min(anchorIndex, targetIndex);
  const end = Math.max(anchorIndex, targetIndex);
  return orderedKeys.slice(start, end + 1);
}

/**
 * Compute the selection after a click on a row.
 *
 * - plain click: select only this row, and make it the anchor; a plain click
 *   on the row that is already the only selected one clears the selection
 * - additive (Ctrl/Cmd): toggle this row, and make it the anchor
 * - range (Shift): select anchor..row, replacing the selection; the anchor stays
 * - additive + range: add anchor..row to the selection
 *
 * A range click without a usable anchor behaves like the same click without
 * Shift, so the first Shift-click simply starts a selection.
 *
 * @param {{ selected: Set<string>, anchor: string|null }} state - Current state
 * @param {Object} click - The click
 * @param {string} click.key - Key of the clicked row
 * @param {string[]} click.orderedKeys - All keys in display order
 * @param {boolean} [click.additive=false] - Ctrl/Cmd held
 * @param {boolean} [click.range=false] - Shift held
 * @returns {{ selected: Set<string>, anchor: string|null }} New state
 */
export function getNextSelection(
  state,
  { key, orderedKeys, additive = false, range = false }
) {
  const rangeKeys =
    range && state.anchor ? getRangeKeys(orderedKeys, state.anchor, key) : [];

  if (rangeKeys.length > 0) {
    const selected = additive ? new Set(state.selected) : new Set();
    rangeKeys.forEach((rangeKey) => selected.add(rangeKey));
    return { selected, anchor: state.anchor };
  }

  if (additive) {
    const selected = new Set(state.selected);
    if (selected.has(key)) {
      selected.delete(key);
    } else {
      selected.add(key);
    }
    return { selected, anchor: key };
  }

  if (state.selected.size === 1 && state.selected.has(key)) {
    return createEmptySelection();
  }
  return { selected: new Set([key]), anchor: key };
}

/**
 * Drop keys that are no longer present (removed or moved rows).
 *
 * @param {{ selected: Set<string>, anchor: string|null }} state - Current state
 * @param {Set<string>} presentKeys - Keys currently in the list
 * @returns {{ selected: Set<string>, anchor: string|null }} Same object if unchanged
 */
export function pruneSelection(state, presentKeys) {
  const anchorGone = state.anchor !== null && !presentKeys.has(state.anchor);
  const staleKeys = [...state.selected].filter((key) => !presentKeys.has(key));
  if (!anchorGone && staleKeys.length === 0) return state;

  const selected = new Set(state.selected);
  staleKeys.forEach((key) => selected.delete(key));
  return { selected, anchor: anchorGone ? null : state.anchor };
}
