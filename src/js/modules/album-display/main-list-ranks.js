// Positions come from the user's ordering, never from the release year or
// the position of the album in the list being viewed.
function findMainList(lists, listId) {
  const current = lists[listId];
  if (!current?.year || current.isMain) return null;
  return (
    Object.values(lists).find(
      (list) => list.isMain && Number(list.year) === Number(current.year)
    ) ?? null
  );
}

function indexRanks(albums) {
  const ranks = new Map();
  albums.forEach(({ album_id: id }, index) => {
    if (id && !ranks.has(id)) ranks.set(id, index + 1);
  });
  return ranks;
}

// Keep background reads separate from editable list state and save snapshots.
// Share a read while viewing the same main list's year. Metadata refreshes
// replace list objects, so even a refresh of the same ID gets a fresh read.
export function createMainListRanks({
  getLists,
  apiCall,
  onChange,
  logger = console,
}) {
  let read = null;
  let ranks = new Map();

  function lookup(albumId) {
    return ranks.get(albumId) ?? null;
  }

  function replace(next) {
    if (
      next.size === ranks.size &&
      [...next].every(([id, rank]) => ranks.get(id) === rank)
    )
      return;
    ranks = next;
    onChange(lookup);
  }

  async function load(entry) {
    let items;
    try {
      items = await apiCall(
        `/api/lists/${encodeURIComponent(entry.main._id)}?profile=ranks`
      );
      if (!Array.isArray(items)) throw new Error('Invalid main list response');
    } catch (error) {
      if (read !== entry) return;
      read = null;
      replace(new Map());
      logger.warn('Could not load main list ranks', error);
      return;
    }
    if (read === entry) replace(indexRanks(items));
  }

  function select(listId) {
    const main = listId ? findMainList(getLists(), listId) : null;
    if (!main || Array.isArray(main._data)) {
      read = null;
      return replace(main ? indexRanks(main._data) : new Map());
    }
    if (read?.main === main) return;
    if (read?.main._id !== main._id) replace(new Map());
    read = { main };
    void load(read);
  }

  return { select, lookup };
}
