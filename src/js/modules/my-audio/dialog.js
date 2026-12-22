import { escapeHtml as esc } from '../../utils/html-utils.js';
import {
  audioRequest,
  refreshAudio,
  recordings,
  playAudio,
  stopAudio,
} from './player.js';
import { renderReview, reviewData } from './review.js';

const mb = (bytes) =>
  (bytes / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 1 }) +
  ' MB';
const size = (tracks) => mb(tracks.reduce((n, t) => n + t.bytes, 0));

function libraryHtml(data) {
  const albums = new Map(data.tracks.map((t) => [t.album_id, t]));
  return `<p>${size(data.tracks)} of ${data.quota} MB used · ${data.tracks.length} tracks</p>
    <progress value="${data.tracks.reduce((sum, t) => sum + t.bytes, 0)}" max="${data.quota * 1_000_000 || 1}"></progress>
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
    <button>Save quota</button></form>`
        : ''
    }`;
}

function albumHtml(album, quota) {
  const tracks = recordings(album.album_id);
  return `<button data-library>‹ All recordings</button><p>${esc(album.artist)} · ${esc(album.album)}</p>
    ${
      quota
        ? `<label class="ma-drop">Drop audio files or a ZIP here
    <input type="file" multiple accept="audio/*,.flac,.alac,.aiff,.opus,.m4a,.zip"></label>
    <p>Up to 150 tracks and 2 GB. Only you can play your recordings. SuShe converts them to AAC, so keep your originals.</p>`
        : '<p>Uploads are disabled.</p>'
    }
    ${
      tracks.length
        ? `<button data-play>▶ Play in SuShe</button>
    ${tracks
      .map(
        (
          t
        ) => `<div class="ma-item"><button data-track="${t.id}">▶ ${t.disc}.${t.position}  ${esc(t.title)}</button>
    <button data-remove="${t.id}" aria-label="Delete ${esc(t.title)}"><i class="fas fa-trash"></i></button></div>`
      )
      .join('')}`
        : ''
    }`;
}

function progressHtml(job) {
  if (!job) return '';
  if (job.status === 'reading') return '<p>Reading files…</p>';
  if (job.status === 'processing')
    return `<p>Converting audio · ${job.completed} / ${job.total}. You can close this window.</p>`;
  return job.errors?.map((error) => `<p>${esc(error)}</p>`).join('') || '';
}

export function openAudio(initialAlbum) {
  let album = initialAlbum;
  let review;
  const dialog = document.createElement('dialog');
  dialog.className = 'ma-dialog';
  dialog.setAttribute('aria-label', 'My Audio');
  dialog.innerHTML = `<header><h2>My Audio</h2><button aria-label="Close" data-close>×</button></header>
    <div role="alert"></div><section>Loading…</section>`;
  document.body.append(dialog);
  dialog.showModal();
  const body = dialog.querySelector('section');
  const alert = dialog.querySelector('[role=alert]');

  function render(data) {
    review = data.job?.review;
    body.innerHTML = review
      ? renderReview(review)
      : progressHtml(data.job) +
        (album ? albumHtml(album, data.quota) : libraryHtml(data));
    const input = body.querySelector('input[type=file]');
    if (input) {
      input.disabled = ['reading', 'processing'].includes(data.job?.status);
      input.onchange = () => upload(input.files);
      const drop = input.parentElement;
      drop.ondragover = (e) => e.preventDefault();
      drop.ondrop = (e) => {
        e.preventDefault();
        if (!input.disabled) upload(e.dataTransfer.files);
      };
    }
  }

  async function run(action) {
    alert.textContent = '';
    body.inert = true;
    try {
      await action();
      render(await refreshAudio());
    } catch (err) {
      alert.textContent = err.message;
    } finally {
      body.inert = false;
    }
  }

  function upload(files) {
    if (!files.length) return;
    if (
      files.length > 150 ||
      Array.from(files).reduce((n, f) => n + f.size, 0) > 2_000_000_000
    ) {
      alert.textContent = 'Choose up to 150 files and 2 GB.';
      return;
    }
    const form = new FormData();
    for (const file of files) form.append('files', file);
    run(async () => {
      alert.textContent = 'Uploading and reading audio…';
      await audioRequest(
        '/uploads?albumId=' + encodeURIComponent(album.album_id),
        'POST',
        form
      );
      alert.textContent = '';
    });
  }

  dialog.onsubmit = (e) => {
    e.preventDefault();
    const form = e.target;
    if (form.id === 'ma-settings')
      run(() =>
        audioRequest('/settings', 'PUT', {
          quota: form.elements.quota.valueAsNumber,
        })
      );
    else
      run(() =>
        audioRequest('/uploads/' + review.id, 'POST', reviewData(form))
      );
  };

  dialog.onclick = (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const d = button.dataset;
    if ('close' in d) dialog.close();
    if ('cancel' in d)
      run(() => audioRequest('/uploads/' + review.id, 'DELETE'));
    if ('library' in d)
      run(() => {
        album = null;
      });
    if (d.album)
      run(() => {
        album = recordings(d.album)[0];
      });
    if ('play' in d || d.track) {
      playAudio(album.album_id, null, d.track);
      dialog.close();
    }
    if (
      d.remove &&
      window.confirm('Delete this private recording from My Audio?')
    ) {
      stopAudio();
      run(() => audioRequest('/tracks/' + d.remove, 'DELETE'));
    }
  };
  const update = (e) => {
    if (!body.inert && !review && !body.querySelector('input:focus'))
      render(e.detail);
  };
  document.addEventListener('my-audio-change', update);
  dialog.onclose = () => {
    document.removeEventListener('my-audio-change', update);
    dialog.remove();
  };
  run(() => {});
}
