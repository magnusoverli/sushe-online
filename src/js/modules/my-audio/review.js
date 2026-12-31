import { formatTime } from '../../utils/time-utils.js';
import { albumHeader } from './album.js';
import { trackOrder } from './track-order.js';
import { trackTitle } from '../../../../utils/track-reference.mjs';
import { escapeHtmlAttr as esc } from '../../utils/html-utils.js';

const normalize = (value) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const TITLE_SCORE = 10;
const POSITION_SCORE = 5;
const LENGTH_SCORE = 2;
const LENGTH_TOLERANCE_MS = 2000;
function score(item, track, i) {
  const title = normalize(trackTitle(track));
  const number = Number(track.number ?? track.position) || i + 1;
  const disc = Number(track.disc) || 1;
  const sameNumber = item.position === number && disc === item.disc;
  const duration = typeof track === 'object' ? Number(track.length) : 0;
  return (
    (title && title === normalize(item.title) ? TITLE_SCORE : 0) +
    (sameNumber ? POSITION_SCORE : 0) +
    (duration && Math.abs(duration - item.duration) < LENGTH_TOLERANCE_MS
      ? LENGTH_SCORE
      : 0)
  );
}

export function matchFiles({ items, tracks }) {
  tracks = tracks.filter(Boolean);
  const candidates = items.flatMap((item) =>
    tracks.map((track, i) => ({ item, track, i, value: score(item, track, i) }))
  );
  const matches = new Map();
  const used = new Set();
  for (const { item, track, i, value } of candidates.sort(
    (a, b) => b.value - a.value
  )) {
    if (value && !used.has(i) && !matches.has(item)) {
      matches.set(item, {
        title: trackTitle(track),
        position: Number(track.number ?? track.position) || i + 1,
        disc: Number(track.disc) || 1,
      });
      used.add(i);
    }
  }
  return items
    .map((item, i) => ({
      ...item,
      position: item.position || i + 1,
      ...matches.get(item),
      matched: matches.has(item),
    }))
    .sort((a, b) => a.disc - b.disc || a.position - b.position);
}

function rowMarkup(item, number) {
  const { index, title, name, duration } = item;
  return `<div class="ma-row ma-review-row" data-index="${index}">
    <input aria-label="Track number" type="number" min="1" max="999" name="position" value="${number}" required>
    <input list="ma-titles" aria-label="Track title" maxlength="300" name="title" value="${esc(title)}" required>
    <span class="ma-time">${formatTime(duration)}</span>
    <small>${esc(name)}</small>
  </div>`;
}

export function prepareReview(review, existing = []) {
  const rows = matchFiles(review);
  const order = trackOrder([...review.tracks, ...existing, ...rows]);
  return { ...review, rows, order, replacing: existing.length > 0 };
}

export function renderReview(review) {
  const { rows, order, replacing } = review.rows
    ? review
    : prepareReview(review);
  const matches = rows.filter((t) => t.matched).length;
  return `${albumHeader(review, rows)}
    <form id="ma-review">
    <datalist id="ma-titles">${review.tracks.map((t) => `<option value="${esc(trackTitle(t))}"></option>`).join('')}</datalist>
    <div class="ma-options">
      <span>${review.tracks.length ? `${matches} of ${rows.length} matched` : 'Check track numbers and titles'}</span>
      <button type="button" class="settings-button" aria-pressed="false" data-files>File names</button>
    </div>
    <div class="ma-row ma-labels"><span>No.</span><span>Track title</span><span>Time</span></div>
    ${rows.map((item) => rowMarkup(item, order.number(item))).join('')}
    ${replacing ? '<p class="ma-warning">Matching track numbers will replace your existing recordings.</p>' : ''}
    ${
      review.tracks.length
        ? ''
        : `<label class="ma-share"><input type="checkbox" name="publish">
    <span>Share this complete tracklist with everyone.<small>Leave unchecked for partial albums. Your audio stays private.</small></span></label>`
    }
    </form>`;
}

export function reviewData(form, order) {
  return {
    publish: !!form.elements.publish?.checked,
    rows: Array.from(form.querySelectorAll('[data-index]'), (row) => ({
      index: Number(row.dataset.index),
      ...order.slot(row.querySelector('[name=position]').valueAsNumber),
      title: row.querySelector('[name=title]').value.trim(),
    })),
  };
}
