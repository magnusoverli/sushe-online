import { escapeHtmlAttr as escapeHtml } from '../../utils/html-utils.js';
import { renderMobileTracks } from './mobile-tracks.js';
import {
  renderMobileCoverSection,
  renderMobileReleaseDate,
} from './cover-parts.js';
import {
  renderMobileArtistRow,
  renderMobileDisqualificationSlot,
  renderMobileGenreRow,
  renderMobilePositionBadge,
  renderMobileTitleRow,
} from './render-parts.js';

const OWNER_MENU_HTML = `<button data-album-menu-btn aria-label="Album actions" class="no-drag text-gray-400 active:text-gray-200" style="display: flex; align-items: center; justify-content: center; width: 100%; height: 100%;">
  <i class="fas fa-ellipsis-v fa-fw" aria-hidden="true"></i>
</button>`;

// The Gothic card's menu glyph: small on screen, but a tap anywhere on the
// title block opens the same menu (see attachMobileMenuZone).
const GOTHIC_MENU_HTML = `<button data-album-menu-btn aria-label="Album actions" class="g-mcard-menu no-drag">
  <i class="fas fa-ellipsis-v fa-fw" aria-hidden="true"></i>
</button>`;

/**
 * Pure card composition. html is card content; outerHTML includes both
 * card and sortable wrapper. badgeHTML/menuHTML/coverOptions are trusted
 * internal slots, never unescaped server content. No handlers are attached.
 */
export function renderMobileAlbumCard(data, index, options = {}) {
  return options.layout === 'gothic'
    ? renderGothicMobileAlbumCard(data, index, options)
    : renderClassicMobileAlbumCard(data, index, options);
}

function renderClassicMobileAlbumCard(
  data,
  index,
  {
    editable = false,
    includeTracks = false,
    badgeHTML = '',
    badgeState = '',
    badgePaddingRight = !editable && data.position != null ? '25px' : '0px',
    includeAvailability = true,
    includeAvailabilityLinks = false,
    coverOptions = {},
    menuHTML = editable ? OWNER_MENU_HTML : '',
  } = {}
) {
  const paddingRight = escapeHtml(badgePaddingRight);
  // Keep the cover part's h-full: .album-row > div overrides flex stretching.
  const html = `
    ${renderMobilePositionBadge(data.position == null ? null : escapeHtml(data.position))}
    <div class="flex items-stretch h-full">
      ${renderMobileCoverSection(data, index, {
        includeAvailability,
        includeAvailabilityLinks,
        coverExtraHtml: renderMobileDisqualificationSlot(data),
        ...coverOptions,
      })}
      <div class="flex-1 min-w-0 pl-0.5 pr-1 flex flex-col justify-evenly h-[130px] leading-[18px]">
        ${renderMobileTitleRow(data, { paddingRight, badgesHtml: badgeHTML, badgeState, stackBadges: true })}
        ${renderMobileArtistRow(data, { paddingRight })}
        <div data-mobile-badge-padding class="flex items-center" style="padding-right: ${paddingRight}">
          <span class="text-[12px] text-gray-400">
            <i class="fas fa-globe fa-xs inline-block w-4 text-center mr-1"></i><span data-field="country-mobile-text">${escapeHtml(data.country || '')}</span>
          </span>
        </div>
        ${renderMobileGenreRow(data, { paddingRight })}
        ${includeTracks ? renderMobileTracks(data, { editable }) : ''}
      </div>
      ${
        menuHTML
          ? `<div class="shrink-0 w-[30px] ${editable ? 'border-l border-gray-700/80' : ''}" style="display: flex; align-items: center; justify-content: center;">${menuHTML}</div>`
          : ''
      }
    </div>
  `;
  return composeCard(
    index,
    html,
    'album-card-wrapper h-[145px]',
    'album-card album-row relative h-[145px] bg-gray-900'
  );
}

function composeCard(index, html, wrapperClassName, className) {
  return {
    wrapperClassName,
    className,
    html,
    outerHTML: `<div class="${wrapperClassName}"><div class="${className}" data-index="${escapeHtml(String(index))}">${html}</div></div>`,
  };
}

/**
 * Gothic Precision's 120px card: rank gutter, cover, an info block
 * (title + menu glyph, artist, "date · country", genres, two tracks) and a
 * rail of fixed icon slots. It keeps every update hook of the classic card;
 * service chips live in the album menu instead.
 */
function renderGothicMobileAlbumCard(
  data,
  index,
  {
    editable = false,
    includeTracks = false,
    badgeHTML = '',
    badgeState = '',
    coverOptions = {},
    menuHTML = editable ? GOTHIC_MENU_HTML : '',
  } = {}
) {
  const position = data.position == null ? null : escapeHtml(data.position);
  const html = `
    ${renderMobilePositionBadge(position)}
    <div class="g-mcard flex items-stretch h-full">
      <div class="g-mcard-rank" aria-hidden="true"></div>
      ${renderMobileCoverSection(data, index, {
        includeAvailability: false,
        includeDate: false,
        wrapperClass: 'g-mcard-cover shrink-0',
        coverExtraHtml: renderMobileDisqualificationSlot(data),
        ...coverOptions,
      })}
      <div class="flex-1 min-w-0 g-mcard-info">
        <div class="g-mcard-head"${editable ? ' data-album-menu-zone' : ''}>
          ${renderMobileTitleRow(data, { omitBadges: true, trailingHtml: menuHTML, wrapperClass: 'flex items-start' })}
          ${renderMobileArtistRow(data)}
          <div class="g-mcard-meta">${renderMobileReleaseDate(data)}<span class="g-mcard-sep" aria-hidden="true">·</span><span data-field="country-mobile-text">${escapeHtml(data.country || '')}</span></div>
          ${renderMobileGenreRow(data)}
        </div>
        ${includeTracks ? renderMobileTracks(data, { editable, plainNames: true }) : ''}
      </div>
      <div data-mobile-album-badges data-badge-state="${escapeHtml(badgeState)}" class="g-mcard-rail">${badgeHTML}</div>
    </div>
  `;
  return composeCard(
    index,
    html,
    'album-card-wrapper h-[120px]',
    'album-card album-row relative h-[120px] g-mcard-card'
  );
}
