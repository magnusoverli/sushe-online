/** Snapshot creation and browser persistence for conflict-aware list writes. */
export function createListSnapshot(albums) {
  if (!albums || !Array.isArray(albums)) return [];
  const snapshot = albums.map((a) => a.album_id || null).filter(Boolean);
  Object.defineProperty(snapshot, 'records', {
    value: Object.fromEntries(
      albums
        .filter((a) => a.album_id)
        .map((album) => {
          const fields = Object.fromEntries(
            Object.entries(album)
              .filter(([key]) => !['points', 'rank', 'position'].includes(key))
              .sort(([left], [right]) => left.localeCompare(right))
          );
          return [album.album_id, JSON.stringify(fields)];
        })
    ),
  });
  return snapshot;
}

function readRecord(snapshot, albumId) {
  try {
    const record = JSON.parse(snapshot.records[albumId]);
    return record?.album_id === albumId ? record : null;
  } catch {
    return null;
  }
}

// A queued save may still need the original snapshot for a three-way rebase.
// Copy just the acknowledged record; never promote drafts or optimistic order.
export function acknowledgeFields(snapshot, { albumId, itemId, patch }) {
  if (!snapshot?.records || !Object.hasOwn(snapshot.records, albumId))
    return snapshot;
  const record = readRecord(snapshot, albumId);
  if (!record || (itemId && record._id !== itemId)) return snapshot;
  const updated = createListSnapshot([{ ...record, ...patch }]).records[
    albumId
  ];
  if (updated === snapshot.records[albumId]) return snapshot;
  return Object.defineProperty([...snapshot], 'records', {
    value: { ...snapshot.records, [albumId]: updated },
  });
}

// A field write can finish while a membership save waits in the queue or
// awaits its response. Carry forward only fields the save left untouched.
export function carryAcknowledgedFields(items, before, latest) {
  if (before === latest || !before?.records || !latest?.records) return items;
  return items.map((item) => {
    const id = item.album_id;
    if (
      !Object.hasOwn(before.records, id) ||
      !Object.hasOwn(latest.records, id) ||
      before.records[id] === latest.records[id]
    )
      return item;
    const base = readRecord(before, id);
    const saved = readRecord(latest, id);
    if (!base || !saved || base._id !== item._id || saved._id !== item._id)
      return item;
    const next = { ...item };
    for (const [field, value] of Object.entries(saved)) {
      if (JSON.stringify(item[field]) === JSON.stringify(base[field]))
        next[field] = value;
    }
    return next;
  });
}

export function saveSnapshotToStorage(listId, snapshot) {
  if (!listId || !snapshot) return;
  try {
    localStorage.setItem(
      `list-snapshot-${listId}`,
      JSON.stringify(
        snapshot.records
          ? { ids: [...snapshot], records: snapshot.records }
          : [...snapshot]
      )
    );
  } catch (error) {
    console.warn('Failed to save snapshot to localStorage:', error.message);
  }
}

export function loadSnapshotFromStorage(listId) {
  if (!listId) return null;
  try {
    const stored = localStorage.getItem(`list-snapshot-${listId}`);
    if (stored) {
      const snapshot = JSON.parse(stored);
      if (Array.isArray(snapshot)) return snapshot;
      if (
        Array.isArray(snapshot?.ids) &&
        snapshot.records &&
        typeof snapshot.records === 'object'
      ) {
        Object.defineProperty(snapshot.ids, 'records', {
          value: snapshot.records,
        });
        return snapshot.ids;
      }
    }
  } catch (error) {
    console.warn('Failed to load snapshot from localStorage:', error.message);
  }
  return null;
}

export function clearSnapshotFromStorage(listId) {
  if (!listId) return;
  try {
    localStorage.removeItem(`list-snapshot-${listId}`);
  } catch (_error) {
    // Storage may be unavailable or disabled.
  }
}
