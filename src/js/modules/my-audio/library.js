import { escapeHtmlAttr as esc } from '../../utils/html-utils.js';
import { albumHeader } from './album.js';
import { recordings } from './player.js';
import { progressBar } from './upload.js';
import { trackOrder } from './track-order.js';

export function renderLibrary(data, album) {
  return (
    progressHtml(data.job) +
    (album ? albumHtml(album, data.quota) : libraryHtml(data))
  );
}
const mb = (bytes) =>
  (bytes / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 1 }) +
  ' MB';
const size = (tracks) => mb(tracks.reduce((n, t) => n + t.bytes, 0));

function libraryHtml(data) {
  const albums = new Map(data.tracks.map((t) => [t.album_id, t]));
  return `<p>${size(data.tracks)} of ${data.quota} MB used · ${data.tracks.length} tracks</p>
    ${progressBar(
      'Audio storage used',
      data.tracks.reduce((sum, t) => sum + t.bytes, 0),
      data.quota * 1_000_000 || 1
    )}
    ${
      Array.from(
        albums.values(),
        (t) => `<button class="ma-item" data-album="${esc(t.album_id)}">
    <span>${esc(t.artist)} · ${esc(t.album)}</span><small>${size(recordings(t.album_id))} ›</small></button>`
      ).join('') ||
      '<p>Choose Add audio files from an album menu to get started.</p>'
    }
    ${
      data.stats
        ? `<form id="ma-settings"><h3>Admin storage settings</h3>
    <p>${mb(data.stats.bytes)} used across all accounts · ${data.stats.tracks} tracks</p>
    <label>Quota per user in MB (0 disables uploads)
    <input name="quota" type="number" min="0" max="1000000" value="${data.quota}" required></label>
    <button class="settings-button">Save quota</button></form>`
        : ''
    }`;
}

function albumHtml(album, quota) {
  const tracks = recordings(album.album_id);
  const order = trackOrder(tracks);
  return `${albumHeader(album, tracks)}
    ${
      quota
        ? `<label class="ma-drop"><i class="fas fa-upload" aria-hidden="true"></i>
    <span>Drop audio files or a ZIP here</span>
    <span class="settings-button g-btn-outline">Choose files</span>
    <input type="file" multiple accept="audio/*,.flac,.alac,.aiff,.opus,.m4a,.zip"></label>
    <p class="dialog-text-quiet">Up to 150 tracks and 2 GB. Only you can play these recordings. SuShe converts them to AAC, so keep your originals.</p>`
        : '<p>Uploads are disabled.</p>'
    }
    ${tracks
      .map(
        (
          t
        ) => `<div class="ma-item"><button data-track="${t.id}"><i class="fas fa-play"></i> ${order.number(t)}  ${esc(t.title)}</button>
    <button class="g-btn g-btn-quiet g-btn-hex" data-remove="${t.id}" aria-label="Delete ${esc(t.title)}"><i class="fas fa-trash"></i></button></div>`
      )
      .join('')}`;
}

function progressHtml(job) {
  if (!job) return '';
  if (job.status === 'preparing')
    return '<p role="status">Preparing upload…</p>';
  if (job.status === 'uploading')
    return `<div class="ma-progress"><div role="status">Upload in progress</div>
      ${progressBar('Uploading audio', job.completed, job.total)}
      <footer><small>${mb(job.completed)} / ${mb(job.total)}</small>
      <button class="settings-button settings-button-danger" data-discard-upload="${esc(job.id)}">Discard upload</button></footer></div>`;
  if (job.status === 'reading')
    return `<p role="status">Reading files…</p>${progressBar('Reading files')}`;
  return job.errors?.map((error) => `<p>${esc(error)}</p>`).join('') || '';
}
