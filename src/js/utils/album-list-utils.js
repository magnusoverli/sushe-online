import { createAlbumIdentity } from './album-identity.js'; /**
 * Album list comparison utilities.
 *
 * Standalone file (no heavy imports) so it can be used by modules
 * that are tested under the Node.js test runner without Vite aliases.
 *
 * @module album-list-utils
 */

/**
 * Creates a normalized key for album comparison (case-insensitive).
 * @param {Object} album - Album object with artist and album properties
 * @returns {string} Normalized key for comparison
 */
export function getAlbumKey(album) {
  return `${album.artist}::${album.album}`.toLowerCase();
}

/**
 * Checks if an album already exists in a list (case-insensitive by artist::album key).
 * @param {Object} album - Album to check
 * @param {Array} list - List of albums to check against
 * @returns {boolean} True if album exists in list
 */
export function isAlbumInList(album, list) {
  const key = getAlbumKey(album);
  return list.some((item) => getAlbumKey(item) === key);
}

/**
 * Whether two entries refer to the same item of one list.
 *
 * Realtime sync and saves can replace the album objects in a list's array, so
 * reference equality alone goes stale. Within a single list `_id` (the list
 * item id) and `album_id` are each unique, so either one identifies the item.
 *
 * @param {Object} a - List entry
 * @param {Object} b - List entry
 * @returns {boolean} True if both entries are the same list item
 */
export function isSameListItem(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a._id && a._id === b._id) return true;
  return Boolean(a.album_id) && a.album_id === b.album_id;
}

/**
 * Stable key for a list entry, used to track it across re-renders.
 * Falls back to the artist/album/release-date identity for entries that have
 * not been saved yet and therefore carry neither id.
 *
 * @param {Object} album - List entry
 * @returns {string} Key that is unique within one list
 */
export function getListItemKey(album) {
  if (album._id) return `item:${album._id}`;
  if (album.album_id) return `album:${album.album_id}`;
  return `identity:${createAlbumIdentity(album)}`;
}
