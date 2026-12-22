import { audioButton } from '../my-audio/player.js';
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

// The Gothic card's menu glyph: small on screen, but a tap anywhere on the
// title block opens the same menu (see attachMobileMenuZone).
const OWNER_MENU_HTML = `<button data-album-menu-btn aria-label="Album actions" class="g-mcard-menu no-drag">
  <i class="fas fa-ellipsis-v fa-fw" aria-hidden="true"></i>
</button>`;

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
 * rail of fixed icon slots. Service chips live in the album menu instead.
 */
export function renderMobileAlbumCard(
  data,
  index,
  {
    editable = false,
    includeTracks = false,
    badgeHTML = '',
    badgeState = '',
    coverOptions = {},
    menuHTML = editable ? OWNER_MENU_HTML : '',
  } = {}
) {
  const position = data.position == null ? null : escapeHtml(data.position);
  const html = `
    ${renderMobilePositionBadge(position)}
    <div class="g-mcard flex items-stretch h-full">
      <div class="g-mcard-rank" aria-hidden="true"></div>
      ${renderMobileCoverSection(data, index, {
        includeDate: false,
        wrapperClass: 'g-mcard-cover shrink-0',
        coverExtraHtml: renderMobileDisqualificationSlot(data),
        ...coverOptions,
      })}
      <div class="flex-1 min-w-0 g-mcard-info">
        <div class="g-mcard-head"${editable ? ' data-album-menu-zone' : ''}>
          ${renderMobileTitleRow(data, { trailingHtml: menuHTML, wrapperClass: 'flex items-start' })}
          ${renderMobileArtistRow(data)}
          <div class="g-mcard-meta">${renderMobileReleaseDate(data)}<span class="g-mcard-sep" aria-hidden="true">·</span><span data-field="country-mobile-text">${escapeHtml(data.country || '')}</span></div>
          ${renderMobileGenreRow(data)}
        </div>
        ${includeTracks ? renderMobileTracks(data, { editable }) : ''}
      </div>
      <div data-mobile-album-badges data-badge-state="${escapeHtml(badgeState)}" class="g-mcard-rail">${badgeHTML}${audioButton(data.albumId)}</div>
    </div>
  `;
  return composeCard(
    index,
    html,
    'album-card-wrapper h-[120px]',
    'album-card album-row relative h-[120px] g-mcard-card'
  );
}
