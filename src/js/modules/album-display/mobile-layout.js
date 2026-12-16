import { escapeHtmlAttr as escapeHtml } from '../../utils/html-utils.js';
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
 * The text a phone card shows for a picked track: "#4 - Name" in Classic,
 * the bare name in Gothic Precision.
 */
export function getMobileTrackLabel(
  display,
  name,
  { plainNames = false } = {}
) {
  if (!display) return '';
  return plainNames ? name || display : display;
}

function renderTrack(data, secondary, editable, plainNames = false) {
  const prefix = secondary ? 'secondary' : 'primary';
  const display = getMobileTrackLabel(
    data[`${prefix}TrackDisplay`],
    data[`${prefix}TrackName`],
    { plainNames }
  );
  const duration = data[`${prefix}TrackDuration`];
  const playable = editable && Boolean(display);
  const playbackAttrs = editable
    ? ` data-track-play-btn="${playable ? 'true' : ''}" data-track-identifier="${escapeHtml(data[`${prefix}Track`] || '')}"`
    : '';
  // The I/II marker takes the same box as the row icons above it (Font
  // Awesome's 1.25em at fa-xs: 11.25px) so markers and icons share a centre
  // line and the track name starts where the other rows' text does.
  return `<div class="mobile-track-row flex items-center ${playable ? 'cursor-pointer active:opacity-70' : ''}"${playbackAttrs}>
    <span class="text-[12px] text-green-400 flex min-w-0 w-full">
      <span class="inline-block w-[11.25px] text-center mr-1 shrink-0 text-2xs font-semibold font-serif">${secondary ? 'II' : 'I'}:</span><span data-field="${secondary ? 'secondary-' : ''}track-mobile-text" class="truncate flex-1 min-w-0">${escapeHtml(display || '')}</span>${duration ? `<span data-field="${prefix}-track-mobile-duration" class="shrink-0 ml-1 tabular-nums">(${escapeHtml(duration)})</span>` : ''}
    </span>
  </div>`;
}

/**
 * Pure 145px card composition. html is card content; outerHTML includes both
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
  // The 130px info stack sits inside the shared 145px card and wrapper.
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
        ${includeTracks ? `${renderTrack(data, false, editable)}${renderTrack(data, true, editable)}` : ''}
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
        ${includeTracks ? `${renderTrack(data, false, editable, true)}${renderTrack(data, true, editable, true)}` : ''}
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
