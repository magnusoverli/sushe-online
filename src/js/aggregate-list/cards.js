/**
 * Aggregate list card markup (revealed cards, reveal-mode cards and
 * pre-reveal placeholders).
 */
import { escapeHtml } from '../utils/html-utils.js';
import { isGothicUi } from '../utils/ui-variant.js';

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
    ? `<img src="${escapeHtml(album.coverImage)}" alt="${escapeHtml(album.album)}" width="64" height="64" loading="lazy" decoding="async" class="w-14 h-14 lg:w-16 lg:h-16 rounded-sm object-cover">`
    : '<div class="w-14 h-14 lg:w-16 lg:h-16 rounded-sm bg-gray-700 flex items-center justify-center"><i class="fas fa-compact-disc text-ornament text-xl"></i></div>';
}

function votersHtml(album) {
  return album.voters
    .map(
      (v) =>
        `<span class="voter-chip"><span class="text-gray-300">${escapeHtml(v.username)}</span><span class="text-faint ml-0.5">#${v.position}</span></span>`
    )
    .join('');
}

/** Key that identifies an album across re-rankings. */
export function albumKey(album) {
  return album.albumId
    ? `id:${album.albumId}`
    : `${album.artist || ''}::${album.album || ''}`;
}

/** Rank movement against the official result: ▲ up, ▼ down, blank same. */
export function deltaHtml(delta) {
  if (!delta) return '';
  return delta > 0
    ? `<span class="up" aria-label="Up ${delta}">▲${delta}</span>`
    : `<span class="down" aria-label="Down ${-delta}">▼${-delta}</span>`;
}

export function gothicVotersHtml(album) {
  return album.voters
    .map(
      (v) =>
        `<span class="agg-voter"><span class="agg-voter-name">${escapeHtml(v.username)}</span> ${v.position}</span>`
    )
    .join('<span class="agg-sep" aria-hidden="true">·</span>');
}

export function countedLists(album) {
  return album.voterCount ?? album.voters.length;
}

export function gothicAverageHtml(album) {
  const avg = formatPosition(Math.round(album.averagePosition));
  const count = countedLists(album);
  const lists = `${count} list${count === 1 ? '' : 's'}`;
  const sep = '<span class="agg-sep" aria-hidden="true">·</span>';
  return `avg ${avg}${sep}${lists}`;
}

export function gothicMetaHtml(album, average) {
  return `<span class="agg-points">${album.totalPoints}</span> pts<span class="agg-sep" aria-hidden="true">·</span>${average}`;
}

/** Keep the movement slot reserved even when the rank hasn't changed. */
export function gothicRowInnerHtml(album, { delta = 0 } = {}) {
  const average = gothicAverageHtml(album);
  return (
    '<div class="agg-rank">' +
    `<div class="position-badge ${medalClass(album.rank)}">${album.rank}</div>` +
    `<span class="agg-delta">${deltaHtml(delta)}</span>` +
    '</div>' +
    `<div class="agg-cover">${coverHtml(album)}</div>` +
    '<div class="agg-body">' +
    `<h3 class="agg-title">${escapeHtml(album.album || 'Unknown Album')}</h3>` +
    `<div class="agg-artist">${escapeHtml(album.artist || 'Unknown Artist')}</div>` +
    `<div class="agg-meta">${gothicMetaHtml(album, average)}</div>` +
    `<div class="agg-voters">${gothicVotersHtml(album)}</div>` +
    '</div>' +
    '<div class="agg-score">' +
    `<div class="agg-points">${album.totalPoints}</div>` +
    '<div class="agg-points-label">points</div>' +
    `<div class="agg-avg">${average}</div>` +
    '</div>'
  );
}

/** Class list of a Gothic row; the podium gets its points in the accent. */
export function gothicRowClass(album) {
  return `album-card agg-row${album.rank <= 3 ? ' agg-podium' : ''}`;
}

function gothicAlbumCardHtml(album, fadeIn, style) {
  return (
    `<div class="${gothicRowClass(album)}${fadeIn ? ' animate-fade-in' : ''}" data-rank="${album.rank}" data-key="${escapeHtml(albumKey(album))}"${style}>` +
    gothicRowInnerHtml(album) +
    '</div>'
  );
}

/**
 * Compact album card. Pass `fadeInDelayMs` to fade the card in (revealed
 * list); reveal-mode cards are shown by burning their overlay away instead.
 */
export function albumCardHtml(
  album,
  { fadeInDelayMs, gothic = isGothicUi() } = {}
) {
  const fadeIn = fadeInDelayMs !== undefined;
  const style = fadeIn
    ? ` style="animation-delay: ${fadeInDelayMs}ms; opacity: 0;"`
    : '';
  if (gothic) return gothicAlbumCardHtml(album, fadeIn, style);
  const className = `album-card album-card-compact bg-gray-800/50 rounded-lg p-3${fadeIn ? ' animate-fade-in' : ''}`;
  return (
    `<div class="${className}" data-rank="${album.rank}"${style}>` +
    '<div class="flex items-center gap-3">' +
    `<div class="position-badge ${medalClass(album.rank)} text-gray-200 shrink-0">${album.rank}</div>` +
    `<div class="shrink-0">${coverHtml(album)}</div>` +
    '<div class="flex-1 min-w-0">' +
    '<div class="card-header">' +
    '<div class="card-title-area">' +
    `<h3 class="font-bold text-white text-sm lg:text-base truncate">${escapeHtml(album.album || 'Unknown Album')}</h3>` +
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
export function revealCardHtml(album) {
  return (
    `<div class="reveal-card-wrapper" data-reveal-rank="${album.rank}">` +
    albumCardHtml(album) +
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
    '<div class="w-16 h-16 lg:w-20 lg:h-20 rounded-sm bg-gray-700/50 flex items-center justify-center shrink-0">' +
    '<i class="fas fa-question text-ornament text-2xl"></i>' +
    '</div>' +
    '<div class="flex-1 min-w-0">' +
    '<div class="h-5 bg-gray-700/50 rounded-sm w-2/3 mb-2"></div>' +
    '<div class="h-4 bg-gray-700/30 rounded-sm w-1/2"></div>' +
    '</div>' +
    '<div class="shrink-0">' +
    '<i class="fas fa-lock text-ornament"></i>' +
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
      albumCardHtml(album, {
        fadeInDelayMs: Math.min(index * 50, 500),
      })
    )
    .join('');
}

export { EMPTY_LIST_HTML };
