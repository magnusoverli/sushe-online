import { audioButton } from '../my-audio/player.js';
import { escapeHtmlAttr as escapeHtml } from '../../utils/html-utils.js';
import { renderAvailabilityBadges } from './availability-badges.js';
import { getPositionBadgeColor } from './position-badge.js';
import { renderTaxonomyTrigger } from './taxonomy-details.js';
import { EMPTY_FIELD_CLASS } from './empty-field.js';
export {
  getDisplayCoverSources,
  getCoverLoadMode,
  renderCoverImage,
  renderDesktopCoverCell,
  renderMobileCoverSection,
} from './cover-parts.js';

export function renderSummaryBadge(data, { mobile = false } = {}) {
  if (!data.summary) return '';

  const mobileClass = mobile ? ' summary-badge-mobile' : '';
  return `<div class="summary-badge${mobileClass}"
    data-summary="${escapeHtml(data.summary)}"
    data-album-id="${escapeHtml(data.albumId || '')}"
    data-source="${escapeHtml(data.summarySource || '')}"
    data-album-name="${escapeHtml(data.albumName)}"
    data-artist="${escapeHtml(data.artist)}">
    <i class="fas fa-book-open"></i>
  </div>`;
}

export function renderRecommendationBadge(data, { mobile = false } = {}) {
  if (!data.recommendedBy) return '';

  const mobileClass = mobile ? ' recommendation-badge-mobile' : '';
  return `<div class="recommendation-badge${mobileClass}"
    data-recommended-by="${escapeHtml(data.recommendedBy)}"
    data-recommended-at="${escapeHtml(data.recommendedAt || '')}"
    data-album-name="${escapeHtml(data.albumName)}"
    data-artist="${escapeHtml(data.artist)}">
    <i class="fas fa-thumbs-up ${mobile ? 'icon-filled' : ''}"></i>
  </div>`;
}

export function renderDisqualificationBadge(data) {
  if (!data.isDisqualified) return '';

  const reason = data.disqualificationReason || '';
  const accessibleText = reason
    ? `Disqualified from ranking: ${reason}`
    : 'Disqualified from ranking';
  return `<span data-disqualification-badge role="note"
    class="inline-flex items-center gap-1 text-[10px] leading-4 font-semibold text-red-300 border border-red-800 bg-red-950/60 rounded-sm px-1"
    title="${escapeHtml(accessibleText)}" aria-label="${escapeHtml(accessibleText)}">
    <i class="fas fa-ban text-[9px]" aria-hidden="true"></i>
    <span>Disqualified</span>
  </span>`;
}

export function renderMobileDisqualificationSlot(data) {
  return `<span data-disqualification-slot class="mobile-disqualification-slot">${renderDisqualificationBadge(data)}</span>`;
}

export function renderMobileTaxonomyBadge(data) {
  return renderTaxonomyTrigger(data.taxonomy, {
    mobile: true,
    albumName: data.albumName,
    artist: data.artist,
  });
}

export function renderDesktopAlbumCell(data, options = {}) {
  const badgesHtml = options.badgesHtml || '';
  const availabilityHtml =
    options.includeAvailability === false
      ? ''
      : renderAvailabilityBadges(data.availability, {
          links: options.includeAvailabilityLinks ? data.availabilityLinks : [],
        });
  const taxonomyHtml = options.includeTaxonomy
    ? renderTaxonomyTrigger(data.taxonomy, {
        albumName: data.albumName,
        artist: data.artist,
      })
    : '';
  const titleAttr = options.includeTitle
    ? ` title="${escapeHtml(data.albumName)}"`
    : '';
  const releaseDateHtml =
    data.releaseDate || options.alwaysShowReleaseDate
      ? `<div class="text-xs release-date-display ${data.yearMismatch ? 'text-danger cursor-help' : 'text-gray-400'}" ${data.yearMismatch ? `title="${escapeHtml(data.yearMismatchTooltip || '')}"` : ''}>${escapeHtml(data.releaseDate || '')}</div>`
      : '';
  const metadataHtml =
    releaseDateHtml || data.isDisqualified || options.alwaysShowReleaseDate
      ? `<div class="album-meta-row flex items-center gap-2 mt-0.5 min-w-0">
          ${releaseDateHtml}
          <span data-disqualification-slot class="inline-flex min-w-0">${renderDisqualificationBadge(data)}</span>
        </div>`
      : '';

  return `<div class="${options.cellClass || 'album-cell flex flex-col justify-start'}">
    <div class="flex items-center gap-2 min-w-0">
      <span class="album-name font-semibold text-gray-200 truncate"${titleAttr}>${escapeHtml(data.albumName)}</span>
      ${audioButton(data.albumId)}
      <div data-desktop-album-badges data-badge-state="${escapeHtml(options.badgeState || '')}" class="album-badge-strip">${badgesHtml}${options.includeTaxonomy ? `<span class="album-taxonomy-slot" data-taxonomy-slot>${taxonomyHtml}</span>` : ''}</div>
    </div>
    ${metadataHtml}
    ${availabilityHtml}
  </div>`;
}

export function renderDesktopArtistCell(data, options = {}) {
  const hasArtist = Boolean(data.artist);
  const textClass = hasArtist
    ? options.textClass || 'text-gray-200'
    : options.emptyTextClass || EMPTY_FIELD_CLASS;
  const interactiveClass =
    options.interactive === false ? '' : ' cursor-pointer hover:text-gray-100';
  const titleAttr = options.includeTitle
    ? ` title="${escapeHtml(data.artist)}"`
    : '';

  return `<div class="${options.cellClass || 'artist-cell flex items-center'}">
    <span class="album-cell-text ${textClass} truncate${interactiveClass}"${titleAttr}>${escapeHtml(data.artist)}</span>
  </div>`;
}

export function renderDesktopGenreCell(data, slot, options = {}) {
  const value = slot === 2 ? data.genre2 : data.genre1;
  const display = slot === 2 ? data.genre2Display : data.genre1Display;
  const defaultClass = slot === 2 ? data.genre2Class : data.genre1Class;
  const emptyText = options.emptyText ?? (slot === 2 ? 'Genre 2' : 'Genre 1');
  const text = value ? display : emptyText;
  const textClass = value
    ? options.textClass || defaultClass || 'text-gray-300'
    : options.emptyTextClass || defaultClass || EMPTY_FIELD_CLASS;
  const interactiveClass =
    options.interactive === false ? '' : ' cursor-pointer hover:text-gray-100';
  const titleAttr = options.includeTitle
    ? ` title="${escapeHtml(value || emptyText)}"`
    : '';

  return `<div class="${options.cellClass || `flex items-center genre-${slot}-cell`}">
    <span class="album-cell-text ${textClass} truncate${interactiveClass}"${titleAttr}>${escapeHtml(text)}</span>
  </div>`;
}

export function renderMobilePositionBadge(position) {
  if (position === null) return '';

  const color = getPositionBadgeColor(position);
  return `<div class="mobile-position-badge"
    style="--rank-ink: ${color}" data-position-element="true">
    <span style="display: block; line-height: 1">${position}</span>
  </div>`;
}

// Only recommendation rows include a leading icon.
function mobileRowIcon(iconClass) {
  return iconClass ? `<i class="${iconClass}"></i>` : '';
}

export function renderMobileTitleRow(data, options = {}) {
  const titleClass =
    options.titleClass || 'text-gray-100 leading-tight truncate min-w-0';
  const titleSpanClass = options.titleSpanClass
    ? ` class="${options.titleSpanClass}"`
    : '';
  return `<div data-mobile-title-row class="${options.wrapperClass || 'flex items-center relative'}">
    <h3 class="${titleClass}">
      ${mobileRowIcon(options.iconClass)}<span data-field="album-mobile-title"${titleSpanClass} title="${escapeHtml(data.albumName)}">${escapeHtml(data.albumName)}</span>
    </h3>
    ${audioButton(data.albumId)}
    ${options.trailingHtml || ''}
  </div>`;
}

export function renderMobileArtistRow(data, options = {}) {
  const spanClass = options.spanClass ? ` class="${options.spanClass}"` : '';
  return `<div class="${options.wrapperClass || 'flex items-center'}">
    <p class="${options.textClass || 'text-[12px] text-gray-400 truncate min-w-0'}">
      ${mobileRowIcon(options.iconClass)}<span data-field="artist-mobile-text"${spanClass} title="${escapeHtml(data.artist)}">${escapeHtml(data.artist)}</span>
    </p>
  </div>`;
}

export function renderMobileGenreRow(data, options = {}) {
  const value =
    data.genre1 && data.genre2
      ? `${data.genre1}${options.separator || ' / '}${data.genre2}`
      : data.genre1 || data.genre2 || '';
  const emptyText = options.emptyText || '';
  const valueSpanClass = options.valueSpanClass
    ? ` class="${options.valueSpanClass}"`
    : '';
  return `<div class="${options.wrapperClass || 'flex items-center min-w-0'}">
    <span class="${options.textClass || 'text-[12px] text-gray-400 truncate min-w-0'}" title="${escapeHtml(value || emptyText)}">
      ${mobileRowIcon(options.iconClass)}<span data-field="genre-mobile-text"${valueSpanClass}>${value ? escapeHtml(value) : options.emptyHtml || escapeHtml(emptyText)}</span>
    </span>
  </div>`;
}
