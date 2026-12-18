export function mergeListDetails(base, revision, response) {
  if (
    revision == null ||
    response?.revision !== revision ||
    !Array.isArray(base) ||
    !Array.isArray(response.items) ||
    base.length !== response.items.length
  )
    return null;
  const details = new Map(response.items.map((item) => [item?._id, item]));
  if (details.size !== base.length) return null;
  const merged = [];
  for (const item of base) {
    const extra = details.get(item._id);
    if (!item._id || !extra || extra.album_id !== item.album_id) return null;
    details.delete(item._id);
    const { tracks, summary, summary_source, recommended_by, recommended_at } =
      extra;
    merged.push({
      ...item,
      tracks,
      summary,
      summary_source,
      recommended_by,
      recommended_at,
    });
  }
  return merged;
}

export function fetchCoreList(apiCall, listId, options = {}) {
  return apiCall(
    `/api/lists/${encodeURIComponent(listId)}?profile=core`,
    options
  )
    .then((items) => ({ items, profile: 'core' }))
    .catch((error) => {
      if (error?.name === 'AbortError' || options.signal?.aborted) {
        throw error;
      }

      return apiCall(`/api/lists/${encodeURIComponent(listId)}`, options).then(
        (items) => ({
          items,
          profile: 'full',
        })
      );
    });
}

export async function loadListStartupData({
  apiCall,
  candidateTargetId,
  logger,
}) {
  try {
    const query = candidateTargetId
      ? `?selectedListId=${encodeURIComponent(candidateTargetId)}`
      : '';
    const bootstrap = await apiCall(`/api/app-bootstrap${query}`);
    const candidateDataPromise =
      bootstrap.selectedListId && bootstrap.selectedListItems
        ? Promise.resolve({
            items: bootstrap.selectedListItems,
            profile: bootstrap.selectedListProfile || 'core',
          })
        : null;

    return {
      candidateDataPromise,
      fetchedLists: bootstrap.lists || {},
      fetchedGroups: bootstrap.groups || [],
      recommendationYears: bootstrap.recommendationYears || [],
    };
  } catch (error) {
    logger.warn('App bootstrap failed, falling back to legacy load:', error);
    const candidateDataPromise = candidateTargetId
      ? fetchCoreList(apiCall, candidateTargetId).catch(() => null)
      : null;
    const [fetchedLists, fetchedGroups, recYearsData] = await Promise.all([
      apiCall('/api/lists'),
      apiCall('/api/groups'),
      apiCall('/api/recommendations/years').catch(() => ({ years: [] })),
    ]);

    return {
      candidateDataPromise,
      fetchedLists,
      fetchedGroups,
      recommendationYears: recYearsData.years || [],
    };
  }
}

export function buildListMetadataEntries(fetchedLists) {
  const newLists = {};
  Object.keys(fetchedLists).forEach((listId) => {
    const meta = fetchedLists[listId];
    newLists[listId] = {
      ...meta,
      _id: listId,
      name: meta.name || 'Unknown',
      year: meta.year || null,
      isMain: meta.isMain || false,
      count: meta.count || 0,
      groupId: meta.groupId || null,
      sortOrder: meta.sortOrder || 0,
      _data: null,
      updatedAt: meta.updatedAt || null,
      createdAt: meta.createdAt || null,
    };
  });
  return newLists;
}

export function resolveLastSelectedList({
  requestedListId,
  localLastListId,
  serverLastListId,
  lists,
}) {
  const hasList = (listId) =>
    Object.prototype.hasOwnProperty.call(lists, listId);

  if (requestedListId && hasList(requestedListId)) return requestedListId;
  if (localLastListId && hasList(localLastListId)) return localLastListId;
  if (serverLastListId && hasList(serverLastListId)) return serverLastListId;
  return null;
}

export function parseAlbumDeepLink(location) {
  const params = new URLSearchParams(location?.search || '');
  const listId = params.get('listId')?.trim();
  const albumId = params.get('albumId')?.trim();

  return listId && albumId ? { listId, albumId } : null;
}
