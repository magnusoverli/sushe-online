/**
 * Aggregate list card markup (revealed cards, reveal-mode cards and
 * pre-reveal placeholders).
 */
import { escapeHtml } from '../modules/html-utils.js';

const MEDAL_CLASSES = { 1: 'gold', 2: 'silver', 3: 'bronze' };
const EMPTY_LIST_HTML =
  '<div class="text-center py-12 text-gray-400">No albums in the aggregate list yet.</div>';

/** 'gold' | 'silver' | 'bronze' | '' for a 1-based place. */
export function medalClass(place) {
  return MEDAL_CLASSES[place] || '';
}

/** Format a position with its ordinal suffix (1st, 2nd, 3rd, 4th, ...). */
export function formatPosition(pos) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = pos % 100;
  return pos + (s[(v - 20) % 10] || s[v] || s[0]);
}

function coverHtml(album) {
  return album.coverImage
    ? `<img src="${escapeHtml(album.coverImage)}" alt="${escapeHtml(album.album)}" width="64" height="64" loading="lazy" decoding="async" class="w-14 h-14 md:w-16 md:h-16 rounded-sm object-cover">`
    : '<div class="w-14 h-14 md:w-16 md:h-16 rounded-sm bg-gray-700 flex items-center justify-center"><i class="fas fa-compact-disc text-gray-500 text-xl"></i></div>';
}

function votersHtml(album) {
  return album.voters
    .map(
      (v) =>
        `<span class="voter-chip"><span class="text-gray-300">${escapeHtml(v.username)}</span><span class="text-gray-500 ml-0.5">#${v.position}</span></span>`
    )
    .join('');
}

/**
 * Compact album card. Pass `fadeInDelayMs` to fade the card in (revealed
 * list); reveal-mode cards are shown by burning their overlay away instead.
 */
export function albumCardHtml(album, index, { fadeInDelayMs } = {}) {
  const fadeIn = fadeInDelayMs !== undefined;
  const className = `album-card album-card-compact bg-gray-800/50 rounded-lg p-3${fadeIn ? ' animate-fade-in' : ''}`;
  const style = fadeIn
    ? ` style="animation-delay: ${fadeInDelayMs}ms; opacity: 0;"`
    : '';
  return (
    `<div class="${className}" data-rank="${album.rank}"${style}>` +
    '<div class="flex items-center gap-3">' +
    `<div class="position-badge ${medalClass(index + 1)} text-gray-200 shrink-0">${album.rank}</div>` +
    `<div class="shrink-0">${coverHtml(album)}</div>` +
    '<div class="flex-1 min-w-0">' +
    '<div class="card-header">' +
    '<div class="card-title-area">' +
    `<h3 class="font-bold text-white text-sm md:text-base truncate">${escapeHtml(album.album || 'Unknown Album')}</h3>` +
    '</div>' +
    `<div class="card-voters">${votersHtml(album)}</div>` +
    '</div>' +
    '<div class="card-stats">' +
    `<span class="text-gray-400 truncate">${escapeHtml(album.artist || 'Unknown Artist')}</span>` +
    '<span class="stat-divider">·</span>' +
    `<span class="points">${album.totalPoints} pts</span>` +
    '<span class="stat-divider">·</span>' +
    `<span>avg ${formatPosition(Math.round(album.averagePosition))}</span>` +
    '</div>' +
    '</div>' +
    '</div>' +
    '</div>'
  );
}

/** Reveal-mode card: the album card covered by a burnable overlay. */
export function revealCardHtml(album, index) {
  return (
    `<div class="reveal-card-wrapper" data-reveal-rank="${album.rank}">` +
    albumCardHtml(album, index) +
    `<div class="burn-overlay" data-rank="${album.rank}">` +
    `<span class="rank-preview">#${album.rank}</span>` +
    '<div class="ember-container"></div>' +
    '</div>' +
    '</div>'
  );
}

/** Locked placeholder card shown before the list is revealed. */
export function placeholderCardHtml(rank, delayMs) {
  return (
    `<div class="album-card bg-gray-800/30 rounded-lg p-4 animate-fade-in" style="animation-delay: ${delayMs}ms; opacity: 0;">` +
    '<div class="flex items-center gap-4">' +
    `<div class="position-badge ${medalClass(rank)} text-gray-200 shrink-0">${rank}</div>` +
    '<div class="w-16 h-16 md:w-20 md:h-20 rounded-sm bg-gray-700/50 flex items-center justify-center shrink-0">' +
    '<i class="fas fa-question text-gray-600 text-2xl"></i>' +
    '</div>' +
    '<div class="flex-1 min-w-0">' +
    '<div class="h-5 bg-gray-700/50 rounded-sm w-2/3 mb-2"></div>' +
    '<div class="h-4 bg-gray-700/30 rounded-sm w-1/2"></div>' +
    '</div>' +
    '<div class="shrink-0">' +
    '<i class="fas fa-lock text-gray-600"></i>' +
    '</div>' +
    '</div>' +
    '</div>'
  );
}

/** Render the revealed list (normal mode, after the reveal was seen). */
export function renderAggregateList(container, data) {
  if (!data.albums || data.albums.length === 0) {
    container.innerHTML = EMPTY_LIST_HTML;
    return;
  }
  container.innerHTML = data.albums
    .map((album, index) =>
      albumCardHtml(album, index, {
        fadeInDelayMs: Math.min(index * 50, 500),
      })
    )
    .join('');
}

export { EMPTY_LIST_HTML };
