import { escapeHtmlAttr as escapeHtml } from '../../utils/html-utils.js';
import { computeGridTemplate } from '../column-config.js';
import { renderDesktopCoverCell } from './cover-parts.js';
import {
  renderDesktopAlbumCell,
  renderDesktopArtistCell,
  renderDesktopGenreCell,
} from './render-parts.js';
import { EMPTY_FIELD_CLASS } from './empty-field.js';
import { renderNowPlayingEq } from '../../utils/now-playing-eq.js';

/**
 * Parts of an editable desktop row whose own click opens an editor, picker or
 * panel. Row-level gestures (click to select) leave these to their own handlers.
 */
export const DESKTOP_ROW_CELL_ACTION_SELECTOR = [
  '.country-cell',
  '.genre-1-cell',
  '.genre-2-cell',
  '.comment-cell',
  '.comment-2-cell',
  '.track-cell',
  '.taxonomy-trigger',
].join(', ');

// "#3 - Name": the "#3" gets its own span so it can be set smaller. The
// text stays the same, so anything reading textContent is unaffected.
export function renderTrackDisplayHtml(display) {
  const match = String(display || '').match(/^(#\d+)( - .*)$/s);
  if (!match) return escapeHtml(display || '');
  return `<span class="track-number">${escapeHtml(match[1])}</span>${escapeHtml(match[2])}`;
}

const EMPTY_TRACK_TEXT = 'Pick track';

function renderTrack(data, secondary, editable) {
  const prefix = secondary ? 'secondary' : 'primary';
  const display = data[`${prefix}TrackDisplay`];
  const duration = data[`${prefix}TrackDuration`];
  return `<div class="track-pick-line flex items-center min-w-0${secondary ? ' mt-1' : ''} overflow-hidden w-full" data-pick-line="${prefix}" data-pick-title="${escapeHtml(data[`${prefix}TrackName`] || '')}">
    <span class="inline-block w-5 text-center mr-1 shrink-0 text-2xs font-semibold font-serif text-green-400" title="${secondary ? 'Secondary' : 'Primary'} track">${secondary ? 'II' : 'I'}:</span>
    <span class="track-name-wrap"><span data-field="${prefix}-track-text" class="album-cell-text ${escapeHtml(data[`${prefix}TrackClass`] || 'text-gray-300')} truncate${editable ? ' hover:text-gray-100' : ''}${secondary ? ' text-sm' : ''} min-w-0" title="${escapeHtml(data[`${prefix}Track`] || '')}">${renderTrackDisplayHtml(display)}</span>${renderNowPlayingEq()}</span>
    ${duration ? `<span data-field="${prefix}-track-duration" class="text-xs text-faint shrink-0 ml-auto pl-2 tabular-nums">(${escapeHtml(duration)})</span>` : ''}
  </div>`;
}

const hasTrack = (data, prefix) =>
  !!(data[`${prefix}Track`] && data[`${prefix}TrackDisplay`]);

/**
 * The I and II lines of the desktop track cell. Either may be missing on its
 * own; with neither, an editable cell invites a pick. Two picks get a swap
 * button that appears on hover.
 */
export function renderDesktopTracks(data, editable = false) {
  const primary = hasTrack(data, 'primary');
  const secondary = hasTrack(data, 'secondary');
  if (!primary && !secondary) {
    return editable
      ? `<div class="flex items-center min-w-0"><span data-field="primary-track-text" class="album-cell-text ${EMPTY_FIELD_CLASS} hover:text-gray-100">${EMPTY_TRACK_TEXT}</span></div>`
      : '';
  }
  const swap =
    editable && primary && secondary
      ? '<button type="button" class="track-swap-btn" data-track-swap aria-label="Swap I and II" title="Swap I and II"><i class="fas fa-arrows-alt-v" aria-hidden="true"></i></button>'
      : '';
  return (
    (primary ? renderTrack(data, false, editable) : '') +
    (secondary ? renderTrack(data, true, editable) : '') +
    swap
  );
}

function renderComment(value, secondary, editable) {
  const cellClass = secondary ? 'comment-2' : 'comment';
  const textClass = value
    ? `text-gray-300${editable ? ' hover:text-gray-100' : ''}`
    : `${EMPTY_FIELD_CLASS}${editable ? ' hover:text-gray-100' : ''}`;
  return `<div class="flex items-center ${cellClass}-cell relative${secondary ? '' : ' border-l border-gray-700'} pl-2 self-stretch">
    <span class="album-cell-text ${textClass} line-clamp-2${editable ? ' cursor-pointer' : ''} ${cellClass}-text">${escapeHtml(value || (editable ? (secondary ? 'Comment 2' : 'Comment') : ''))}</span>
  </div>`;
}

/**
 * Pure composition using column-config definitions supplied by the caller.
 * html is cell content; outerHTML includes the row. HTML slots and coverOptions
 * are trusted internal presentation, while album fields are unescaped text.
 */
export function renderDesktopAlbumRow(
  data,
  index,
  {
    columns,
    visibleColumns = columns,
    editable = false,
    badgeHTML = '',
    badgeState = '',
    includeAvailability = true,
    includeAvailabilityLinks = false,
    includeTaxonomy = false,
    coverOptions = {},
  }
) {
  const interactiveClass = editable
    ? ' cursor-pointer hover:text-gray-100'
    : '';
  const genreOptions = {
    interactive: editable,
    includeTitle: !editable,
    ...(editable ? {} : { emptyText: '' }),
  };
  const cellMap = {
    position:
      data.position != null
        ? `<div class="position-cell flex items-center justify-center text-gray-400 font-medium text-sm position-display" data-position-element="true">${escapeHtml(data.position)}</div>`
        : '<div class="position-cell"></div>',
    cover: renderDesktopCoverCell(data, index, coverOptions),
    album: renderDesktopAlbumCell(data, {
      alwaysShowReleaseDate: true,
      badgesHtml: badgeHTML,
      badgeState,
      includeAvailability,
      includeAvailabilityLinks,
      includeTaxonomy,
      includeTitle: !editable,
    }),
    artist: renderDesktopArtistCell(data, {
      interactive: editable,
      includeTitle: !editable,
    }),
    country: `<div class="flex items-center country-cell">
      <span class="album-cell-text ${escapeHtml(data.countryClass || 'text-gray-300')} truncate${interactiveClass}"${editable ? '' : ` title="${escapeHtml(data.country || '')}"`}>${escapeHtml(editable ? data.countryDisplay : data.country || '')}</span>
    </div>`,
    genre_1: renderDesktopGenreCell(data, 1, genreOptions),
    genre_2: renderDesktopGenreCell(data, 2, genreOptions),
    track: `<div class="flex flex-col justify-start track-cell min-w-0${editable ? ' cursor-pointer' : ''} overflow-hidden">
      ${renderDesktopTracks(data, editable)}
    </div>`,
    comment: renderComment(data.comment, false, editable),
    comment_2: renderComment(data.comment2, true, editable),
  };
  const visibleIds = new Set(visibleColumns.map((column) => column.id));
  const html = columns
    .map((column) => {
      const cell = cellMap[column.id];
      if (typeof cell !== 'string') {
        throw new Error(`Unsupported album column: ${column.id}`);
      }
      return visibleIds.has(column.id)
        ? cell
        : cell.replace(/^(<div\s+class=")/, '$1column-hidden ');
    })
    .join('\n');
  const className = 'album-row album-grid gap-4 py-2';
  const gridTemplate = computeGridTemplate(visibleColumns);
  return {
    className,
    gridTemplate,
    html,
    outerHTML: `<div class="${className}" data-index="${escapeHtml(String(index))}" style="grid-template-columns: ${escapeHtml(gridTemplate)}">${html}</div>`,
  };
}

export function renderDesktopAlbumHeader({
  columns,
  visibleColumns = columns,
}) {
  const headerExtras = {
    position: ' text-center',
    album: ' pl-2',
    comment: ' pl-2',
    comment_2: ' pl-2',
  };
  const visibleIds = new Set(visibleColumns.map((column) => column.id));
  const html = columns
    .map((column) => {
      const hidden = visibleIds.has(column.id) ? '' : ' column-hidden';
      return `<div class="${escapeHtml(column.cellClass)}${headerExtras[column.id] || ''}${hidden}">${escapeHtml(column.label)}</div>`;
    })
    .join('\n        ');
  const className =
    'album-header album-grid gap-4 py-2 text-[0.8125rem] font-medium text-gray-200 border-b border-gray-800 sticky top-0 z-10 shrink-0';
  const gridTemplate = computeGridTemplate(visibleColumns);
  return {
    className,
    gridTemplate,
    html,
    outerHTML: `<div class="${className}" style="align-items: center; grid-template-columns: ${escapeHtml(gridTemplate)}">${html}</div>`,
  };
}
