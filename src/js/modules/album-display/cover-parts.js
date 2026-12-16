import { escapeHtmlAttr as escapeHtml } from '../../utils/html-utils.js';
import { PLACEHOLDER_GIF } from '../album-display-shared.js';
import { renderAvailabilityBadges } from './availability-badges.js';

const INITIAL_DESKTOP_COVER_COUNT = 16;
const INITIAL_MOBILE_COVER_COUNT = 8;
export const DISQUALIFIED_COVER_SRC = '/shame-go-t.gif';

const COVER_PLACEHOLDER_SVG = `<div class="album-cover-placeholder rounded-sm bg-gray-800 shadow-lg">
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="text-ornament">
    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
    <circle cx="8.5" cy="8.5" r="1.5"></circle>
    <polyline points="21 15 16 10 5 21"></polyline>
  </svg>
</div>`;

export function getCoverLoadMode(index, isMobile) {
  const initialCount = isMobile
    ? INITIAL_MOBILE_COVER_COUNT
    : INITIAL_DESKTOP_COVER_COUNT;
  return index < initialCount ? 'initial' : 'eager';
}

function getCoverSrc(data) {
  if (data.coverImage) {
    return `data:image/${data.imageFormat};base64,${data.coverImage}`;
  }

  return data.coverThumbUrl || null;
}

export function getDisplayCoverSources(data) {
  if (data.isDisqualified) {
    return {
      src: DISQUALIFIED_COVER_SRC,
      fullSrc: DISQUALIFIED_COVER_SRC,
    };
  }

  const src = getCoverSrc(data);
  return { src, fullSrc: data.coverImageUrl || src };
}

export function renderCoverImage({ src, fullSrc, alt, className, loadMode }) {
  const escapedSrc = escapeHtml(src);
  const escapedFullSrc = escapeHtml(fullSrc || src);
  const escapedAlt = escapeHtml(alt || '');
  const coverData = `data-cover-src="${escapedSrc}" data-full-src="${escapedFullSrc}"`;

  if (loadMode === 'lazy') {
    return `<img src="${escapedSrc}"
      ${coverData}
      alt="${escapedAlt}"
      class="${className}"
      loading="lazy"
      decoding="async"
    >`;
  }

  if (loadMode === 'initial') {
    return `<img src="${escapedSrc}"
      ${coverData}
      alt="${escapedAlt}"
      class="${className}"
      loading="eager"
      decoding="async"
      fetchpriority="high"
    >`;
  }

  return `<img src="${PLACEHOLDER_GIF}"
    data-lazy-src="${escapedSrc}"
    ${coverData}
    alt="${escapedAlt}"
    class="${className}"
    loading="eager"
    decoding="async"
    fetchpriority="low"
  >`;
}

export function renderDesktopCoverCell(data, index, options = {}) {
  const cover = getDisplayCoverSources(data);
  const loadMode = data.isDisqualified
    ? 'initial'
    : options.loadMode || getCoverLoadMode(index, false);
  const placeholderHtml = options.placeholderHtml || COVER_PLACEHOLDER_SVG;
  const badgesHtml = options.badgesHtml || '';

  return `<div class="${options.cellClass || 'cover-cell flex items-center'}">
    <div class="album-cover-container">
      ${
        cover.src
          ? `<div class="w-full h-full" data-cover-media data-cover-image-class="${escapeHtml(options.imageClassName || 'album-cover rounded-sm shadow-lg')}">${renderCoverImage(
              {
                src: cover.src,
                fullSrc: cover.fullSrc,
                alt: data.albumName,
                className:
                  options.imageClassName || 'album-cover rounded-sm shadow-lg',
                loadMode,
              }
            )}</div>`
          : `<div class="w-full h-full" data-cover-media data-cover-image-class="${escapeHtml(options.imageClassName || 'album-cover rounded-sm shadow-lg')}">${placeholderHtml}</div>`
      }
      ${badgesHtml}
    </div>
  </div>`;
}

/** The phone card's release date: amber-flagged when the year is off. */
export function renderMobileReleaseDate(data, options = {}) {
  const dateText = options.dateText ?? data.releaseDate;
  return `<span class="${options.dateClass || `release-date-display text-xs leading-none whitespace-nowrap ${data.yearMismatch ? 'text-danger' : 'text-faint'}`}"
    ${data.yearMismatch ? `title="${escapeHtml(data.yearMismatchTooltip || '')}"` : ''}>${escapeHtml(dateText || '')}</span>`;
}

export function renderMobileCoverSection(data, index, options = {}) {
  const cover = getDisplayCoverSources(data);
  const loadMode = data.isDisqualified
    ? 'initial'
    : options.loadMode || getCoverLoadMode(index, true);
  const coverExtraHtml = options.coverExtraHtml || '';
  const placeholderHtml =
    options.placeholderHtml ||
    '<i class="fas fa-compact-disc text-xl text-ornament"></i>';
  const dateText = options.dateText ?? data.releaseDate;
  const availabilityHtml =
    options.includeAvailability === false
      ? ''
      : renderAvailabilityBadges(data.availability, {
          variant: 'mobile',
          links: options.includeAvailabilityLinks ? data.availabilityLinks : [],
        });
  const dateHtml =
    options.includeDate === false
      ? ''
      : renderMobileReleaseDate(data, {
          dateText,
          dateClass: options.dateClass,
        });
  const wrappedDateHtml =
    dateHtml && options.dateWrapperClass
      ? `<div class="${options.dateWrapperClass}">${dateHtml}</div>`
      : dateHtml;

  return `<div class="${options.wrapperClass || 'h-full shrink-0 w-[88px] flex flex-col items-center justify-evenly pl-0.5'}">
    <div class="${options.coverClass || `mobile-album-cover relative w-20 h-20 flex items-center justify-center ${!cover.src ? 'bg-gray-800 rounded-lg' : ''}`}">
      ${coverExtraHtml}
      ${
        cover.src
          ? `<div class="w-full h-full" data-cover-media data-cover-image-class="${escapeHtml(options.imageClassName || 'w-full h-full rounded-lg object-cover')}">${renderCoverImage(
              {
                src: cover.src,
                fullSrc: cover.fullSrc,
                alt: data.albumName,
                className:
                  options.imageClassName ||
                  'w-full h-full rounded-lg object-cover',
                loadMode,
              }
            )}</div>`
          : `<div class="w-full h-full" data-cover-media data-cover-image-class="${escapeHtml(options.imageClassName || 'w-full h-full rounded-lg object-cover')}">${placeholderHtml}</div>`
      }
    </div>
    ${wrappedDateHtml}
    ${availabilityHtml}
  </div>`;
}
