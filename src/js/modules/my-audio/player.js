import { escapeHtml } from '../../utils/html-utils.js';
import { showToast } from '../toast.js';
import { csrfHeaders } from '../csrf-headers.js';
import { requestWithUploadProgress } from '../upload-request.js';

export async function audioRequest(
  route = '',
  method = 'GET',
  data,
  options = {}
) {
  const binary = data instanceof Blob;
  const headers = csrfHeaders();
  if (data)
    headers['Content-Type'] = binary
      ? 'application/octet-stream'
      : 'application/json';
  const request = options.onUploadProgress ? requestWithUploadProgress : fetch;
  const response = await request('/api/my-audio' + route, {
    ...options,
    method,
    headers,
    body: binary ? data : JSON.stringify(data),
  });
  if ([204, 202].includes(response.status)) return;
  const error = (message) =>
    Object.assign(new Error(message), { status: response.status });
  if (response.status === 413)
    throw error('This upload exceeds the server size limit.');
  if ([408, 504].includes(response.status))
    throw error('The server timed out. Check My Audio before retrying.');
  if (response.redirected || response.status === 401)
    throw error('Your session expired. Sign in again to continue.');
  const result = await response.json().catch(() => {
    throw error(
      'The server did not respond as expected. Check My Audio before retrying.'
    );
  });
  if (!response.ok) throw error(result.error || 'Audio request failed');
  return result;
}

let state = { tracks: [] };
const byAlbum = new Map();
let timer;
let generation = 0;
export function recordings(albumId) {
  return byAlbum.get(albumId) || [];
}

export function findRecording(albumId, title) {
  const tracks = recordings(albumId);
  return (
    tracks.find((t) => t.title === title) ||
    (/^#?\d+$/.test(title)
      ? tracks.find(
          (t) => t.disc === 1 && t.position === Number(title.replace('#', ''))
        )
      : null)
  );
}

export async function refreshAudio() {
  const current = ++generation;
  const data = await audioRequest();
  if (current !== generation) return state;
  const last = state.job;
  state = data;
  byAlbum.clear();
  for (const track of data.tracks) {
    if (!byAlbum.has(track.album_id)) byAlbum.set(track.album_id, []);
    byAlbum.get(track.album_id).push(track);
  }
  clearTimeout(timer);
  document.querySelectorAll('[data-my-audio]').forEach((el) => {
    el.hidden = !recordings(el.dataset.myAudio).length;
  });
  if (
    ['processing', 'reading', 'uploading', 'preparing'].includes(
      data.job?.status
    )
  ) {
    timer = setTimeout(loadAudio, 2000);
  } else if (last?.status === 'processing' && data.job?.status === 'done') {
    const failed = data.job.errors.length;
    showToast(
      failed
        ? failed + ' recordings failed. Check My Audio.'
        : 'Your audio is ready',
      failed ? 'error' : 'success'
    );
  }
  document.dispatchEvent(new CustomEvent('my-audio-change', { detail: data }));
  return data;
}

export function audioButton(albumId) {
  if (!albumId) return '';
  return `<button type="button" data-my-audio="${escapeHtml(albumId)}" aria-label="Play in SuShe" title="Play in SuShe" ${recordings(albumId).length ? '' : 'hidden'}><i class="fas fa-headphones" aria-hidden="true"></i></button>`;
}

export function initializeAudio() {
  document.addEventListener(
    'click',
    (e) => {
      const button = e.target.closest?.('[data-my-audio]');
      if (!button) return;
      e.stopPropagation();
      playAudio(button.dataset.myAudio);
    },
    true
  );
  loadAudio();
}

function loadAudio() {
  refreshAudio().catch((err) =>
    console.warn('Could not refresh My Audio', err)
  );
}

let player;
let queue = [];
let index = 0;
export function stopAudio() {
  if (!player) return;
  player.querySelector('audio').pause();
  player.remove();
  player = null;
  queue = [];
  document.body.classList.remove('with-my-audio');
}

function start(position) {
  const track = queue.at(position);
  if (!track || position < 0) return;
  index = position;
  const audio = player.querySelector('audio');
  player.querySelector('strong').textContent = track.title;
  player.querySelector('small').textContent =
    track.artist + ' · ' + track.album;
  player.querySelector('[data-back]').disabled = index === 0;
  player.querySelector('[data-next]').disabled = index === queue.length - 1;
  audio.src = '/api/my-audio/tracks/' + track.id;
  audio.play().catch((err) => {
    if (err.name === 'NotAllowedError')
      showToast('Press play to start My Audio', 'info');
    else if (err.name !== 'AbortError')
      showToast('Unable to play recording', 'error');
  });
}

export function playAudio(albumId, title, id) {
  const tracks = recordings(albumId);
  const selected = id
    ? tracks.find((t) => t.id === id)
    : title
      ? findRecording(albumId, title)
      : tracks[0];
  if (!selected) return false;
  queue = title ? [selected] : tracks;
  if (!player) {
    player = document.createElement('section');
    player.className = 'my-audio-player';
    player.setAttribute('aria-label', 'My Audio');
    player.innerHTML = `<div aria-live="polite"><strong></strong><small></small></div>
    <button data-back aria-label="Previous track"><i class="fas fa-arrow-left"></i></button>
    <button data-next aria-label="Next track"><i class="fas fa-arrow-right"></i></button>
    <audio controls preload="metadata"></audio>
    <button data-close aria-label="Close player">×</button>`;
    document.body.append(player);
    document.body.classList.add('with-my-audio');
    player.querySelector('[data-back]').onclick = () => start(index - 1);
    player.querySelector('[data-next]').onclick = () => start(index + 1);
    player.querySelector('audio').onended = () => start(index + 1);
    player.querySelector('[data-close]').onclick = stopAudio;
  }
  start(queue.indexOf(selected));
  return true;
}
