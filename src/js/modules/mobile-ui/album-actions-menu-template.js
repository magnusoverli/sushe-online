import { recordings } from '../my-audio/player.js';
import { escapeHtml, escapeHtmlAttr } from '../../utils/html-utils.js';
import { formatReleaseDate } from '../../utils/date-utils.js';
import { getDisplayCoverSources } from '../album-display/cover-parts.js';
import { renderAvailabilityBadges } from '../album-display/availability-badges.js';

/**
 * Thumbnail source for the sheet head: the same cover the card shows
 * (shame cover when disqualified, inline image before URLs).
 * @param {Object} album - Raw album record
 * @returns {string}
 */
function getAlbumThumbSrc(album) {
  const { src } = getDisplayCoverSources({
    isDisqualified: album.is_disqualified === true,
    coverImage: album.cover_image || '',
    imageFormat: album.cover_image_format || 'PNG',
    coverThumbUrl: album.cover_thumb_url || album.cover_image_url || '',
    coverImageUrl: album.cover_image_url || '',
  });
  return src || '';
}

/**
 * Gothic sheet head: cover thumbnail, title, an "artist · date" line and
 * the streaming-service chips, which the Gothic phone card leaves out.
 * @param {Object} album
 * @returns {string}
 */
export function buildGothicActionHeadHtml(album) {
  const src = getAlbumThumbSrc(album);
  const date = formatReleaseDate(album.release_date || '');
  const byline = [album.artist, date].filter(Boolean).join(' · ');
  const thumb = src
    ? `<img src="${escapeHtmlAttr(src)}" alt="" class="g-sheet-thumb" decoding="async">`
    : '<span class="g-sheet-thumb" aria-hidden="true"></span>';
  return `
          <div class="g-sheet-head">
            ${thumb}
            <div class="g-sheet-head-text">
              <h3 class="g-sheet-title truncate">${escapeHtml(album.album)}</h3>
              <p class="g-sheet-byline truncate">${escapeHtml(byline)}</p>
              ${renderAvailabilityBadges(album.availability, {
                variant: 'mobile',
                links: album.availability_links,
              })}
            </div>
          </div>`;
}

export function buildAlbumActionMenuHtml({
  album,
  hasAnyService,
  showSpotifyConnect,
  primaryServiceName,
  showRecommend,
  showDisqualificationAction = false,
}) {
  return `
${buildGothicActionHeadHtml(album)}
          
          <button data-action="edit"
                  class="w-full text-left py-3 px-4 hover:bg-gray-800 rounded-sm">
            <i class="fas fa-edit mr-3 text-gray-400"></i>Edit details
          </button>

          <button data-action="pick-tracks"
                  class="w-full text-left py-3 px-4 hover:bg-gray-800 rounded-sm">
            <i class="fas fa-music mr-3 text-gray-400"></i>Pick tracks
          </button>

          ${album.album_id ? `<button data-action="my-audio" class="w-full text-left py-3 px-4"><i class="fas fa-headphones mr-3 text-gray-400"></i>${recordings(album.album_id).length ? 'Manage audio files' : 'Add audio files'}</button>` : ''}
          ${recordings(album.album_id).length ? '<button data-action="play-local" class="w-full text-left py-3 px-4"><i class="fas fa-play mr-3 text-gray-400"></i>Play in SuShe</button>' : ''}
          ${
            album.availability?.length && !hasAnyService
              ? ''
              : `
          <div class="play-section">
            <button data-action="play-toggle"
                    class="w-full flex items-center justify-between py-3 px-4 hover:bg-gray-800 rounded-sm ${!hasAnyService ? 'opacity-50' : ''}">
              <span>
                <i class="fas fa-play mr-3 text-gray-400"></i>Play album
              </span>
              ${showSpotifyConnect ? '<i class="fas fa-chevron-down text-ornament text-xs transition-transform duration-200" data-chevron></i>' : ''}
            </button>
            
            <!-- Expandable device list (hidden by default) -->
            <div data-play-options class="hidden overflow-hidden transition-all duration-200 ease-out" style="max-height: 0;">
              <div class="ml-4 border-l-2 border-gray-700 pl-4 py-1">
                <!-- Open in app option -->
                <button data-action="open-app"
                        class="w-full text-left py-2.5 px-3 hover:bg-gray-800 rounded-sm flex items-center">
                  <i class="fas fa-external-link-alt mr-3 text-green-500 text-sm"></i>
                  <span class="text-sm">Open in ${primaryServiceName}</span>
                </button>
                
                ${
                  showSpotifyConnect
                    ? `
                <!-- Spotify Connect devices section -->
                <div class="mt-1 pt-1 border-t border-gray-800">
                  <div class="px-3 py-1.5 text-xs text-faint uppercase tracking-wide">Spotify Connect</div>
                  <div data-device-list>
                    <div class="px-3 py-2 text-sm text-gray-400">
                      <i class="fas fa-spinner fa-spin mr-2"></i>Loading devices...
                    </div>
                  </div>
                </div>
                `
                    : ''
                }
              </div>
            </div>
          </div>`
          }

          <button data-action="move"
                  class="w-full text-left py-3 px-4 hover:bg-gray-800 rounded-sm">
            <i class="fas fa-arrow-right mr-3 text-gray-400"></i>Move to list
          </button>

          <button data-action="copy"
                  class="w-full text-left py-3 px-4 hover:bg-gray-800 rounded-sm">
            <i class="fas fa-copy mr-3 text-gray-400"></i>Copy to list
          </button>

          ${
            showDisqualificationAction
              ? `
          <button data-action="disqualification"
                  class="w-full text-left py-3 px-4 hover:bg-gray-800 rounded-sm">
            <i class="fas fa-ban mr-3 text-danger"></i>${album.is_disqualified ? 'Restore ranking eligibility' : 'Disqualify from ranking'}
          </button>
          `
              : ''
          }

          ${
            showRecommend
              ? `
          <button data-action="recommend"
                  class="w-full text-left py-3 px-4 hover:bg-gray-800 rounded-sm">
            <i class="fas fa-thumbs-up mr-3 text-blue-400"></i>Recommend
          </button>
          `
              : ''
          }
          <button data-action="remove"
                  class="w-full text-left py-3 px-4 hover:bg-gray-800 rounded-sm text-danger">
            <i class="fas fa-trash mr-3"></i>Remove from list
          </button>
          
          <button data-action="cancel"
                  class="w-full text-center py-3 px-4 mt-2 bg-gray-800 rounded-sm">
            Cancel
          </button>
`;
}
