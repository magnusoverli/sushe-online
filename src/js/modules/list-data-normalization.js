export function normalizeAlbumRecords(albums) {
  return Array.isArray(albums) ? albums : [];
}

export function createDefaultListEntry(listId, albums) {
  const data = normalizeAlbumRecords(albums);

  return {
    _id: listId,
    name: 'Unknown',
    year: null,
    isMain: false,
    count: data.length,
    _data: data,
    _dataProfile: 'full',
    updatedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };
}

export function normalizeListsMap(newLists = {}) {
  const normalized = {};

  Object.keys(newLists).forEach((listId) => {
    const entry = newLists[listId];

    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return;
    }

    normalized[listId] = entry;
  });

  return normalized;
}
