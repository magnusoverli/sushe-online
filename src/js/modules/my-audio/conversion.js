import { escapeHtmlAttr as esc } from '../../utils/html-utils.js';
import { formatTime } from '../../utils/time-utils.js';
import { progressBar } from './upload.js';
import { albumHeader } from './album.js';
import { trackOrder } from './track-order.js';

function summary(job) {
  const { total, completed, errors, conversion } = job;
  if (job.status === 'done') {
    const ready = total - errors.length;
    const message = errors.length
      ? `${ready} of ${total} ready to play. ${errors.length} failed.`
      : total === 1
        ? 'Your track is ready to play.'
        : `All ${total} tracks are ready to play.`;
    return `<p role="status" class="ma-result ${errors.length ? 'ma-warning' : ''}"><i class="fas ${errors.length ? 'fa-exclamation-triangle' : 'fa-check'}" aria-hidden="true"></i> ${message}</p>`;
  }
  const current = conversion.tracks.find((t) => t.status === 'converting');
  return `<div class="ma-converting">
    <div role="status"><span>${completed} of ${total} processed</span><span>Converting to AAC</span></div>
    ${progressBar('Converting audio', completed * 100 + (current?.percent || 0), total * 100)}
  </div>`;
}

function trackStatus(track) {
  if (track.status === 'failed')
    return '<span class="ma-warning">Failed</span>';
  if (track.status === 'ready')
    return '<span><i class="fas fa-check" aria-hidden="true"></i> Ready</span>';
  if (track.status === 'converting') return `<span>${track.percent}%</span>`;
  return '<span>Queued</span>';
}

function trackRow(track, number) {
  return `<div class="ma-row ma-convert" data-state="${track.status}">
    <span class="ma-number">${number}</span>
    <div>${esc(track.title)}${track.error ? `<small class="ma-warning">${esc(track.error)}</small>` : ''}</div>
    <span class="ma-time">${formatTime(track.duration)}</span>
    ${trackStatus(track)}
    ${track.status === 'converting' ? progressBar(esc(track.title), track.percent) : ''}
  </div>`;
}

export function renderConversion(
  { body, heading, foot, actions },
  job,
  existing
) {
  const done = job.status === 'done';
  const title = done
    ? job.errors.length
      ? 'Conversion finished'
      : 'Conversion complete'
    : 'Converting tracks';
  if (heading.textContent !== title) {
    heading.textContent = title;
    body.parentElement.scrollTop = 0;
    foot.classList.remove('hidden');
    actions.innerHTML = done
      ? `<button class="btn-modal-cancel" data-close>Done</button>
             ${job.total > job.errors.length ? `<button class="btn-primary" data-play="${esc(job.conversion.albumId)}">Play in SuShe</button>` : ''}`
      : '<button class="btn-secondary" data-close>Run in background</button>';
  }

  const { conversion } = job;
  if (body.dataset.job !== job.id) {
    body.dataset.job = job.id;
    body.innerHTML =
      albumHeader(conversion, conversion.tracks) +
      '<div class="ma-queue"></div>';
  }
  const order = trackOrder([...existing, ...conversion.tracks]);
  const queue = body.querySelector('.ma-queue');
  const rows = conversion.tracks
    .map((t) => trackRow(t, order.number(t)))
    .join('');
  queue.innerHTML = summary(job) + rows;
}
