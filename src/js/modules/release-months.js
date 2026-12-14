import { createAlbumIdentity } from '../utils/album-identity.js';
import { releaseDay } from '../../../utils/release-date.mjs';
import { liveAlbumPatches } from './realtime-album-patches.js';

const monthFormatter = new Intl.DateTimeFormat('en', {
  month: 'long',
  timeZone: 'UTC',
});

export function monthName(month) {
  return monthFormatter.format(Date.UTC(2000, month - 1));
}

export function hasReleaseMonth(list, year) {
  return Array.isArray(list._data)
    ? list._data.some((album) => releaseDay(album.release_date, year))
    : list.hasReleaseMonth === true;
}

export function groupReleases(year, sources, format) {
  const seen = new Set();
  const months = new Map();
  // Visit the main list first so its picks and comments win for duplicates.
  const ordered = [...sources].sort(
    (a, b) => Number(b.isMain) - Number(a.isMain)
  );
  for (const { albums, isMain } of ordered) {
    albums.forEach((album, index) => {
      const day = releaseDay(album.release_date, year, format);
      if (!day) return;
      const key = album.album_id || createAlbumIdentity(album);
      if (seen.has(key)) return;
      seen.add(key);
      const month = Number(day.slice(5, 7));
      if (!months.has(month)) months.set(month, []);
      months
        .get(month)
        .push({ album, day, mainRank: isMain ? index + 1 : null });
    });
  }
  for (const entries of months.values()) {
    entries.sort((a, b) =>
      a.mainRank || b.mainRank
        ? (a.mainRank ?? Infinity) - (b.mainRank ?? Infinity)
        : a.day.localeCompare(b.day)
    );
  }
  return new Map([...months].sort(([a], [b]) => a - b));
}

// Read unloaded lists only on expansion. Keep those reads separate from the
// editor's data, write revisions and saved snapshots. Metadata refreshes replace
// list objects, naturally invalidating the corresponding cached requests.
export function createReleaseLoader({ apiCall, getLists, getCurrentUser }) {
  const requests = new WeakMap();

  async function readSource(list) {
    if (list._data?.length && list._dataProfile !== 'core') return list._data;
    if (!requests.has(list)) {
      const generation = liveAlbumPatches.generation;
      const request = apiCall(`/api/lists/${encodeURIComponent(list._id)}`);
      requests.set(list, { request, generation });
    }
    const { request, generation } = requests.get(list);
    try {
      const albums = await request;
      liveAlbumPatches.applyAfter(albums, generation);
      return albums;
    } catch (error) {
      requests.delete(list);
      throw error;
    }
  }

  return async function loadMonths(groupId, year) {
    const lists = Object.values(getLists()).filter(
      (list) => list.groupId === groupId && (list.count || list._data?.length)
    );
    const sources = await Promise.all(
      lists.map(async (list) => ({
        albums: await readSource(list),
        isMain: Boolean(list.isMain),
      }))
    );
    return groupReleases(year, sources, getCurrentUser()?.dateFormat);
  };
}
