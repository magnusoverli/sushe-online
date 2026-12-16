// Add Album modal: result-row markup and the small view rules behind it
// (release types, "already in this list", the type filter). Pure functions,
// no DOM access, so desktop and mobile render the same rows.
import { escapeHtml, escapeHtmlAttr } from '../utils/html-utils.js';
import { getAlbumKey } from '../utils/album-list-utils.js';

// 1x1 transparent GIF: keeps the <img> box until the lazy cover loads.
const BLANK_IMAGE =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** Release types the search keeps, in filter order. */
export const RELEASE_TYPES = ['Album', 'EP'];
const TYPE_FILTER_LABELS = { Album: 'Albums', EP: 'EPs' };

/** Cover placeholder shown when no provider has artwork. */
export function coverPlaceholderHTML() {
  return '<span class="add-album-cover-empty"><i class="fas fa-image" aria-hidden="true"></i></span>';
}

/** Busy state shown in a row's cover while the album is being added. */
export function coverSpinnerHTML() {
  return '<span class="add-album-cover-empty"><span class="add-album-spinner" aria-hidden="true"></span></span>';
}

/** Placeholder for an artist portrait (circle). */
export function artistPlaceholderHTML() {
  return '<span class="add-album-artist-empty"><i class="fas fa-user" aria-hidden="true"></i></span>';
}

/**
 * One artist row. Every text value is escaped here.
 * @param {{name: string, warning?: boolean, secondary?: string, meta: string}} artist
 */
export function artistRowHTML({ name, warning = false, secondary = '', meta }) {
  return `
    <span class="artist-image-container shrink-0 add-album-artist-portrait is-loading">${artistPlaceholderHTML()}</span>
    <span class="add-album-row-main">
      <span class="add-album-row-title">${escapeHtml(name)}${
        warning
          ? '<i class="fas fa-exclamation-triangle add-album-warning" title="Non-Latin script - no Latin version found" aria-hidden="true"></i>'
          : ''
      }</span>
      ${secondary ? `<span class="add-album-row-sub">${escapeHtml(secondary)}</span>` : ''}
      <span class="add-album-row-sub artist-country">${escapeHtml(meta)}</span>
    </span>
    <i class="fas fa-chevron-right add-album-row-chevron" aria-hidden="true"></i>
  `;
}

/**
 * One album row. The cover <img> keeps the data-* hooks the lazy cover
 * loader reads; `coverUrl` renders a known cover straight away.
 * @param {Object} row
 * @param {string} row.title
 * @param {string} row.artist - Credited artist(s), shown under the title
 * @param {string} row.year
 * @param {string} row.type - MusicBrainz primary type (Album, EP)
 * @param {string} row.releaseGroupId
 * @param {number} row.index
 * @param {string|null} [row.coverUrl]
 * @param {boolean} [row.isNew] - Released this calendar year
 * @param {boolean} [row.inList] - Already in the list being added to
 */
export function albumRowHTML({
  title,
  artist,
  year,
  type,
  releaseGroupId,
  index,
  coverUrl = null,
  isNew = false,
  inList = false,
}) {
  const img = coverUrl
    ? `<img src="${escapeHtmlAttr(coverUrl)}" alt="" class="add-album-cover-img">`
    : `<img data-artist="${escapeHtmlAttr(artist)}"
          data-album="${escapeHtmlAttr(title)}"
          data-release-group-id="${escapeHtmlAttr(releaseGroupId)}"
          data-index="${index}"
          alt="" class="add-album-cover-img" src="${BLANK_IMAGE}">`;
  return `
    <span class="album-cover-container add-album-cover${coverUrl ? '' : ' is-loading'}">${img}</span>
    <div class="add-album-row-main">
      <div class="add-album-row-title" title="${escapeHtmlAttr(title)}">${escapeHtml(title)}</div>
      <div class="add-album-row-sub">
        ${year ? `<span class="add-album-year">${escapeHtml(year)}</span>` : ''}
        ${type ? `<span class="add-album-tag">${escapeHtml(type)}</span>` : ''}
        ${isNew ? '<span class="add-album-tag is-new">New</span>' : ''}
        <span class="add-album-row-artist">${escapeHtml(artist)}</span>
      </div>
    </div>
    ${albumRowActionHTML(inList)}
  `;
}

export function albumRowActionHTML(inList) {
  return inList
    ? '<span class="add-album-in-list"><i class="fas fa-check" aria-hidden="true"></i><span>In list</span></span>'
    : '<span class="add-album-add" aria-hidden="true"><i class="fas fa-plus"></i><span class="add-album-add-label">Add</span></span>';
}

/** Accessible name for an album row (the row itself is the button). */
export function albumRowLabel({ title, artist, year, inList }) {
  const what = [title, artist, year].filter(Boolean).join(', ');
  return inList ? `${what}. Already in this list` : `Add ${what}`;
}

/**
 * Lookup for "is this release already in the list?". Matches on the
 * MusicBrainz release-group id first, then on the artist/album name pair
 * the add flow's own duplicate check uses.
 * @param {Array|null} albums - The target list's albums
 * @returns {{has: (album: {id?: string, artist: string, title: string}) => boolean}}
 */
export function createListMembership(albums) {
  if (!Array.isArray(albums) || albums.length === 0)
    return { has: () => false };
  const ids = new Set(albums.map((a) => a.album_id).filter(Boolean));
  const keys = new Set(albums.map(getAlbumKey));
  return {
    has: ({ id, artist, title }) =>
      (!!id && ids.has(id)) || keys.has(getAlbumKey({ artist, album: title })),
  };
}

/**
 * Type filter chips for a result set: All plus one per type present. Returns
 * an empty list when only one type is present (nothing to filter).
 * @param {string[]} types - Primary type of each result
 * @returns {Array<{value: string, label: string, count: number}>}
 */
export function typeFilterOptions(types) {
  const counts = RELEASE_TYPES.map((type) => ({
    value: type,
    label: TYPE_FILTER_LABELS[type],
    count: types.filter((t) => t === type).length,
  })).filter((option) => option.count > 0);
  if (counts.length < 2) return [];
  return [{ value: 'all', label: 'All', count: types.length }, ...counts];
}

/** Chip markup for typeFilterOptions(); `active` is the selected value. */
export function typeFilterHTML(options, active = 'all') {
  return options
    .map(
      ({ value, label, count }) =>
        `<button type="button" class="add-album-chip" data-filter="${escapeHtmlAttr(value)}" aria-pressed="${value === active}">${escapeHtml(label)} <span class="add-album-chip-count">${count}</span></button>`
    )
    .join('');
}

/** "3 artists", "1 album" */
export function countLabel(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
