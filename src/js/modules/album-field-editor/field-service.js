import { patchAlbumCopies, patchListItem } from '../app-state.js';
import { liveAlbumPatches } from '../realtime-album-patches.js';
import { markListUnsaved } from '../unsaved-lists.js';

// Country and genre are shared album metadata. Comments belong to one list
// item, and their drafts must outlive the row (including a full list render).
export function createFieldService({
  apiCall,
  findItem,
  showToast,
  handleLockedError,
  publishAlbum = patchAlbumCopies,
  publishItem = patchListItem,
  markUnsaved = markListUnsaved,
}) {
  const writes = new Map();
  const drafts = new Map();

  function metadataSaver(listId, item, field, choices, restore) {
    const current = item[field] || '';
    let closed = false;
    return (input) => {
      if (closed) return;
      closed = true;
      const term = input.trim().toLowerCase();
      const value = term ? choices.find((s) => s.toLowerCase() === term) : '';
      const album = findItem(listId, item);
      const latestValue = album?.[field] || '';
      if (
        !album ||
        value === undefined ||
        value === latestValue ||
        (restore && input === current)
      ) {
        restore?.(album ? latestValue : current);
        return;
      }
      if (!album.album_id) {
        showToast('Cannot update - album not linked', 'error');
        restore?.(latestValue);
        return;
      }
      // Classic replaces its inline input optimistically. The popover
      // leaves the cached display span for the normal state update.
      if (restore) {
        restore(value);
        album[field] = value;
      }
      return writeMetadata(album.album_id, field, value, () => {
        const latest = findItem(listId, item);
        if (restore && latest?.[field] === value) {
          latest[field] = latestValue;
          restore(latestValue);
        }
      });
    };
  }

  async function writeMetadata(albumId, field, value, revert) {
    const key = `${albumId}:${field}`;
    const token = Symbol();
    writes.set(key, token);
    const generation = liveAlbumPatches.generation;
    const patch = { [field]: value || null };
    const route = field === 'country' ? 'country' : 'genres';
    const label = field === 'country' ? 'Country' : 'Genre';
    try {
      await apiCall(`/api/albums/${encodeURIComponent(albumId)}/${route}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      if (writes.get(key) !== token) return;
      publishAlbum(albumId, patch, generation);
      showToast(`${label} ${value ? 'updated' : 'cleared'}`);
    } catch (error) {
      if (writes.get(key) !== token) return;
      if (!handleLockedError(error))
        showToast(`Error saving ${label.toLowerCase()}`, 'error');
      revert();
    } finally {
      if (writes.get(key) === token) writes.delete(key);
    }
  }

  function commentDraft(listId, item, field) {
    const key = `${listId}:${item._id || item.album_id}:${field}`;
    if (drafts.has(key)) return drafts.get(key);
    const base = item[field] || '';
    const owner = { draft: true };
    const draft = { value: base, saving: false, update, discard, save };

    function update(value) {
      draft.value = value;
      if (value === base) return discard();
      drafts.set(key, draft);
      markUnsaved(listId, true, owner);
    }

    function discard() {
      if (draft.saving) return;
      drafts.delete(key);
      markUnsaved(listId, false, owner);
    }

    async function save({ dismissing = false } = {}) {
      if (draft.saving) return false;
      const value = draft.value.trim();
      const latest = findItem(listId, item);
      if (!latest) {
        showToast('Album was removed while editing', 'error');
        discard();
        return false;
      }
      const current = latest[field] || '';
      if (draft.value === base || value === base || current === value) {
        discard();
        return true;
      }
      if (current !== base) {
        showToast(
          dismissing
            ? 'This comment changed elsewhere. Reopen the comment to review your draft.'
            : 'This comment changed elsewhere. Your draft is kept; press Escape to load the current comment.',
          'error'
        );
        return false;
      }
      if (!latest.album_id) {
        showToast('Cannot update - album not identified', 'error');
        return false;
      }
      draft.saving = true;
      try {
        await writeComment(listId, latest, field, value);
      } catch (error) {
        if (!handleLockedError(error)) {
          showToast(
            dismissing
              ? 'Comment not saved. Reopen the comment to retry your draft.'
              : 'Comment not saved. Your draft is kept; press Enter to retry.',
            'error'
          );
        }
        return false;
      } finally {
        draft.saving = false;
      }
      discard();
      return true;
    }
    return draft;
  }

  async function writeComment(listId, album, field, value) {
    const route = field === 'comments_2' ? 'comment2' : 'comment';
    await apiCall(
      `/api/lists/${encodeURIComponent(listId)}/items/${encodeURIComponent(album.album_id)}/${route}`,
      { method: 'PATCH', body: JSON.stringify({ comment: value || null }) }
    );
    publishItem(listId, album._id, { [field]: value });
  }

  return { metadataSaver, commentDraft };
}
