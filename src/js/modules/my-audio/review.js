import { trackTitle } from '../../utils/track-reference.js';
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

function rowMarkup(item) {
  const { index, disc, position, title, name, duration } = item;
  return `<div class="ma-review-row" data-index="${index}">
    <small>${esc(name)} · ${Math.floor(duration / 60000)}:${String(Math.floor(duration / 1000) % 60).padStart(2, '0')} ${item.matched ? '· Matched' : ''}</small>
    <input aria-label="Disc" type="number" min="1" max="999" name="disc" value="${disc}" required>
    <input aria-label="Track" type="number" min="1" max="999" name="position" value="${position}" required>
    <input list="ma-titles" aria-label="Track title" maxlength="300" name="title" value="${esc(title)}" required>
  </div>`;
}

export function renderReview(review) {
  return `<h3>${esc(review.artist)} · ${esc(review.album)}</h3><p>Check disc, track number and title. Matching disc and track numbers replace your existing recordings.</p>
    <form id="ma-review">
    <datalist id="ma-titles">${review.tracks.map((t) => `<option value="${esc(trackTitle(t))}"></option>`).join('')}</datalist>
    <div class="ma-review-row"><span>Disc</span><span>Track</span><span>Title</span></div>
    ${matchFiles(review).map(rowMarkup).join('')}
    ${
      review.tracks.length
        ? ''
        : `<label><input type="checkbox" name="publish"> This is the complete album. Share the confirmed tracklist with everyone.</label>
    <p>Leave unchecked for partial albums. Only you can play your recordings.</p>`
    }
    <footer><button type="button" data-cancel>Discard</button><button class="ma-primary">Confirm and convert</button></footer>
    </form>`;
}

export function reviewData(form) {
  return {
    publish: !!form.elements.publish?.checked,
    rows: Array.from(form.querySelectorAll('[data-index]'), (row) => ({
      index: Number(row.dataset.index),
      disc: row.querySelector('[name=disc]').valueAsNumber,
      position: row.querySelector('[name=position]').valueAsNumber,
      title: row.querySelector('[name=title]').value.trim(),
    })),
  };
}
