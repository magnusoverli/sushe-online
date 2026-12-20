import { getListRevision, rememberListRevision } from './list-revisions.js';
import { isListUnsaved } from './unsaved-lists.js';
import { stateEvents } from './state-events.js';

export async function requestTransfer(
  deps,
  { albums, sourceListId, targetListId, mode }
) {
  const {
    apiCall,
    getListData,
    getLists,
    setListData,
    getCurrentList,
    displayAlbums,
    updateListNav = () => {},
  } = deps;
  if ([sourceListId, targetListId].some((id) => isListUnsaved(id, true))) {
    throw new Error('Save pending changes before transferring albums');
  }
  const sourceRevision = getListRevision(sourceListId);
  if (sourceRevision == null || albums.some((item) => !item._id)) {
    throw new Error('Reload the list before transferring albums');
  }
  const target = getListData(targetListId);
  const targetRevision = target ? getListRevision(targetListId) : undefined;
  if (target && targetRevision == null)
    throw new Error('Reload the destination before transferring albums');
  const result = await apiCall(
    `/api/lists/${encodeURIComponent(sourceListId)}/transfer`,
    {
      method: 'POST',
      transferTarget: targetListId,
      headers: { 'If-Match': `"${sourceRevision}"` },
      body: JSON.stringify({
        mode,
        targetListId,
        targetRevision,
        itemIds: albums.map((item) => item._id),
      }),
    }
  );
  const inserted = new Map(
    result.inserted.map((item) => [item.sourceItemId, item])
  );
  const transferred = albums.filter((item) => inserted.has(item._id));
  const skipped = albums.filter((item) => !inserted.has(item._id));
  if (!inserted.size) return { transferred, skipped };

  const countsOf = () =>
    [sourceListId, targetListId].map((id) => getLists()[id]?.count);
  const previousCounts = countsOf();

  function apply(id, revision, items, profile = getLists()[id]?._dataProfile) {
    if (isListUnsaved(id, true) || getListRevision(id) !== revision) return;
    rememberListRevision(id, result.revisions[id]);
    setListData(id, items, true, { profile });
    if (getCurrentList() === id) displayAlbums(items);
  }
  const source = getListData(sourceListId);
  if (mode === 'move' && source) {
    apply(
      sourceListId,
      sourceRevision,
      source.filter((item) => !inserted.has(item._id))
    );
  }
  const destination = getListData(targetListId);
  if (
    destination &&
    targetRevision != null &&
    destination.length + inserted.size === result.targetCount
  ) {
    const copies = transferred.map((album) => {
      const copy = {
        ...album,
        _id: inserted.get(album._id)._id,
        recommended_by: null,
        recommended_at: null,
      };
      delete copy.listId;
      delete copy.list_id;
      return copy;
    });
    // Recommendation attribution depends on the destination year.
    apply(targetListId, targetRevision, [...destination, ...copies], 'core');
  } else if (!destination && getLists()[targetListId]) {
    getLists()[targetListId].count = result.targetCount;
    rememberListRevision(targetListId, result.revisions[targetListId]);
  }
  // The server skips the echo to this tab, so refresh the sidebar counts here.
  if (countsOf().some((count, i) => count !== previousCounts[i]))
    updateListNav();
  stateEvents.publish('lists');
  stateEvents.publish('list-membership');
  return { transferred, skipped };
}
