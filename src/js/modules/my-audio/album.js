import { escapeHtmlAttr as esc } from '../../utils/html-utils.js';
import { formatTime } from '../../utils/time-utils.js';

export function audioCover(albumId) {
  return '/api/albums/' + encodeURIComponent(albumId) + '/cover?size=thumb';
}

export function albumHeader(album, tracks) {
  const time = tracks.reduce(
    (sum, track) => sum + (track.duration ?? track.duration_ms),
    0
  );
  return `<div class="dialog-subject">
    <div class="dialog-subject-cover"><i class="fas fa-music" aria-hidden="true"></i><img alt="" src="${audioCover(album.albumId ?? album.album_id)}"></div>
    <div class="dialog-subject-text"><p class="dialog-subject-title">${esc(album.album)}</p>
      <p class="dialog-subject-sub">${esc(album.artist)}</p></div>
    ${tracks.length ? `<span class="ma-total">${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'} · ${formatTime(time)}</span>` : ''}
  </div>`;
}
