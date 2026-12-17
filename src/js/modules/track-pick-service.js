import { createKeyedTaskQueue } from '../utils/keyed-task-queue.js';
import { getListData, patchListItem } from './app-state.js';
import { getItemListId, rememberListRevision } from './list-revisions.js';
import { applyTrackPick, swapTrackPicks } from '../utils/track-pick-rules.js';

const enqueuePick = createKeyedTaskQueue();

export function createTrackPickService(deps = {}) {
  const { apiCall = async () => {} } = deps;
  const lastPicks = new Map();

  function normalizeTrackPicks(result = null) {
    return {
      primaryTrack: result?.primary_track || '',
      secondaryTrack: result?.secondary_track || '',
    };
  }

  async function persistPicks(listItemId, picks) {
    const result = await apiCall(
      `/api/track-picks/${encodeURIComponent(listItemId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          primary_track: picks.primaryTrack || null,
          secondary_track: picks.secondaryTrack || null,
        }),
      }
    );
    const normalized = normalizeTrackPicks(result);
    const listId = result?.listId || getItemListId(listItemId);
    rememberListRevision(listId, result?.revision);
    patchListItem(listId, listItemId, {
      primary_track: normalized.primaryTrack || null,
      secondary_track: normalized.secondaryTrack || null,
    });
    lastPicks.set(listItemId, normalized);
    return normalized;
  }

  function findItem(listItemId) {
    return getListData(getItemListId(listItemId))?.find(
      (entry) => entry._id === listItemId
    );
  }

  /**
   * Queue a change computed from the item's picks at the moment it runs, so
   * quick consecutive presses build on each other instead of racing.
   */
  function enqueueChange(listItemId, change) {
    return enqueuePick(listItemId, () => {
      const item = findItem(listItemId);
      const current = item
        ? normalizeTrackPicks(item)
        : lastPicks.get(listItemId) || normalizeTrackPicks();
      return persistPicks(listItemId, change(current, item?.tracks || []));
    });
  }

  /**
   * Put a track in a slot (or clear it when it already holds that track).
   * @param {string} listItemId
   * @param {string} trackName
   * @param {'primary'|'secondary'} slot
   */
  function updateTrackPick(listItemId, trackName, slot) {
    return enqueueChange(listItemId, (current, tracks) =>
      applyTrackPick(current, trackName, slot, tracks)
    );
  }

  function swapPicks(listItemId) {
    return enqueueChange(listItemId, (current) => swapTrackPicks(current));
  }

  function setTrackPicks(listItemId, picks) {
    return enqueuePick(listItemId, () => persistPicks(listItemId, picks));
  }

  /**
   * Set one slot to a raw value (a title or `#N`), read against the item's
   * picks when the change runs. A value equal to the other slot clears it.
   */
  function setTrackPickSlot(listItemId, slot, value) {
    return enqueueChange(listItemId, (current) => {
      const key = slot === 'primary' ? 'primaryTrack' : 'secondaryTrack';
      const otherKey = slot === 'primary' ? 'secondaryTrack' : 'primaryTrack';
      const next = { ...current, [key]: value || '' };
      if (next[key] && next[otherKey] === next[key]) next[otherKey] = '';
      return next;
    });
  }

  function clearTrackPicks(listItemId) {
    return setTrackPicks(listItemId, { primaryTrack: '', secondaryTrack: '' });
  }

  return {
    updateTrackPick,
    swapTrackPicks: swapPicks,
    clearTrackPicks,
    setTrackPicks,
    setTrackPickSlot,
  };
}
