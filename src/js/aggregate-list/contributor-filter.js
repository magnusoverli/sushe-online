/**
 * Gothic AOTY list with a contributor filter: a chip per contributor that
 * leaves their list out and re-ranks the rest on the spot. Rows are keyed
 * by album and kept across re-rankings, so they glide to their new place
 * instead of being redrawn; the toolbar and status line keep their size
 * whatever is toggled, so nothing above the list shifts.
 */
import { escapeHtml } from '../utils/html-utils.js';
import {
  EMPTY_LIST_HTML,
  albumKey,
  countedLists,
  deltaHtml,
  gothicAverageHtml,
  gothicMetaHtml,
  gothicRowClass,
  gothicRowInnerHtml,
  gothicVotersHtml,
  medalClass,
} from './cards.js';
import { canRescore, contributorNames, rescoreAlbums } from './rescore.js';

const URL_PARAM = 'without';
const MOVE_MS = 320;
const MOVE_EASING = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
const FADE_STEP_MS = 50;
const FADE_MAX_MS = 500;
const NONE_COUNTED_HTML =
  '<div class="agg-empty">No lists counted. Turn a contributor back on.</div>';
const renderedAlbums = new WeakMap();

function chipHtml(name, counted) {
  return `<button type="button" class="agg-chip" data-contributor="${escapeHtml(name)}" aria-pressed="${counted}">${escapeHtml(name)}</button>`;
}

function toolbarHtml(names, excluded) {
  return (
    '<div class="agg-filter" role="group" aria-label="Lists counted">' +
    '<span class="agg-filter-label">Counting</span>' +
    `<div class="agg-chips">${names.map((n) => chipHtml(n, !excluded.has(n))).join('')}</div>` +
    '<button type="button" class="agg-filter-reset">Reset</button>' +
    '</div>' +
    '<p class="agg-filter-status" aria-live="polite"></p>'
  );
}

export function statusText(counted, total) {
  return counted === total
    ? `All ${total} lists · official result`
    : `${counted} of ${total} lists · unofficial`;
}

/** Excluded contributors named in the URL, limited to real contributors. */
export function excludedFromUrl(search, names) {
  const raw = new URLSearchParams(search).get(URL_PARAM) || '';
  const known = new Set(names);
  return new Set(raw.split(',').filter((n) => known.has(n)));
}

function syncUrl(win, excluded) {
  const url = new URL(win.location.href);
  if (excluded.size) url.searchParams.set(URL_PARAM, [...excluded].join(','));
  else url.searchParams.delete(URL_PARAM);
  win.history.replaceState(win.history.state, '', url);
}

function prefersReducedMotion(win) {
  return win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
}

function buildRow(doc, album, delta) {
  const row = doc.createElement('div');
  row.dataset.key = albumKey(album);
  row.className = gothicRowClass(album);
  row.dataset.rank = String(album.rank);
  row.innerHTML = gothicRowInnerHtml(album, { delta });
  renderedAlbums.set(row, album);
  return row;
}

function updateRow(row, album, delta) {
  if (row.classList.contains('animate-fade-in')) {
    row.classList.remove('animate-fade-in');
    row.style.animationDelay = '';
    row.style.opacity = '';
  }
  if (row.dataset.rank !== String(album.rank)) {
    row.className = gothicRowClass(album);
    row.dataset.rank = String(album.rank);
    const badge = row.querySelector('.position-badge');
    badge.className = `position-badge ${medalClass(album.rank)}`;
    badge.textContent = album.rank;
    row.querySelector('.agg-delta').innerHTML = deltaHtml(delta);
  }
  // Re-scoring returns a new album but keeps the full voter list on the card.
  const previous = renderedAlbums.get(row);
  if (previous?.voters !== album.voters) {
    row.querySelector('.agg-voters').innerHTML = gothicVotersHtml(album);
  }
  const pointsChanged = previous?.totalPoints !== album.totalPoints;
  const averageChanged =
    !previous ||
    previous.averagePosition !== album.averagePosition ||
    countedLists(previous) !== countedLists(album);
  renderedAlbums.set(row, album);
  if (!pointsChanged && !averageChanged) return;

  const average = gothicAverageHtml(album);
  row.querySelector('.agg-meta').innerHTML = gothicMetaHtml(album, average);
  if (pointsChanged) {
    row.querySelector('.agg-score .agg-points').textContent = album.totalPoints;
  }
  if (averageChanged) row.querySelector('.agg-avg').innerHTML = average;
}

function measureTops(rowsEl) {
  const tops = new Map();
  for (const row of rowsEl.children) {
    if (row.dataset.key) tops.set(row.dataset.key, row.offsetTop);
  }
  return tops;
}

/** Slide moved rows from their old place and fade new ones in (FLIP). */
function animateRows(rows, firstTops, added) {
  // Finish measuring the entire list before starting any animations.
  const offsets = rows.map((row) =>
    added.has(row) ? 0 : firstTops.get(row.dataset.key) - row.offsetTop
  );
  rows.forEach((row, index) => {
    if (added.has(row)) {
      row.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOVE_MS });
      return;
    }
    const dy = offsets[index];
    if (dy) {
      row.animate(
        [{ transform: `translateY(${dy}px)` }, { transform: 'none' }],
        { duration: MOVE_MS, easing: MOVE_EASING }
      );
    }
  });
}

/**
 * Put `albums` in `rowsEl`, reusing the row of each album already shown.
 * @param {Map<string, number>} officialRanks - rank of each album key
 */
export function updateRows(rowsEl, albums, officialRanks, { animate }) {
  const doc = rowsEl.ownerDocument;
  const firstTops = animate ? measureTops(rowsEl) : new Map();
  const existing = new Map(
    [...rowsEl.children].map((row) => [row.dataset.key, row])
  );
  const added = new Set();
  const rows = albums.map((album) => {
    const key = albumKey(album);
    const delta = officialRanks.has(key)
      ? officialRanks.get(key) - album.rank
      : 0;
    const row = existing.get(key);
    if (row) {
      existing.delete(key);
      updateRow(row, album, delta);
      return row;
    }
    const fresh = buildRow(doc, album, delta);
    added.add(fresh);
    return fresh;
  });
  if (!albums.length) {
    rowsEl.innerHTML = NONE_COUNTED_HTML;
    return;
  }
  if (added.size === rows.length) {
    rowsEl.replaceChildren(...rows);
  } else {
    for (const row of existing.values()) row.remove();
    let next = rowsEl.firstElementChild;
    for (const row of rows) {
      if (row === next) next = next.nextElementSibling;
      else rowsEl.insertBefore(row, next);
    }
  }
  if (animate) animateRows(rows, firstTops, added);
}

function fadeInFirstRender(rowsEl) {
  [...rowsEl.children].forEach((row, i) => {
    row.classList.add('animate-fade-in');
    row.style.animationDelay = `${Math.min(i * FADE_STEP_MS, FADE_MAX_MS)}ms`;
    row.style.opacity = '0';
  });
}

/**
 * Render the revealed Gothic list, with the filter when it can work.
 * `useUrl` keeps the filter in the page URL; the in-app view turns it off.
 */
export function mountAggregateList(
  container,
  data,
  { win = window, useUrl = true } = {}
) {
  const albums = data.albums || [];
  if (!albums.length) {
    container.innerHTML = EMPTY_LIST_HTML;
    return;
  }
  const names = contributorNames(albums);
  const filterable = names.length > 1 && canRescore(albums);
  const excluded =
    filterable && useUrl
      ? excludedFromUrl(win.location.search, names)
      : new Set();
  const officialRanks = new Map(albums.map((a) => [albumKey(a), a.rank]));

  container.innerHTML =
    (filterable ? toolbarHtml(names, excluded) : '') +
    '<div class="agg-rows"></div>';
  const rowsEl = container.querySelector('.agg-rows');
  const status = container.querySelector('.agg-filter-status');

  const render = (animate) => {
    const ranked = excluded.size ? rescoreAlbums(albums, excluded) : albums;
    updateRows(rowsEl, ranked, officialRanks, {
      animate: animate && !prefersReducedMotion(win),
    });
    if (!filterable) return;
    container.classList.toggle('agg-filtered', excluded.size > 0);
    status.textContent = statusText(names.length - excluded.size, names.length);
  };

  render(false);
  if (!prefersReducedMotion(win)) fadeInFirstRender(rowsEl);
  if (!filterable) return;

  container.querySelector('.agg-filter').addEventListener('click', (e) => {
    const chip = e.target.closest('.agg-chip');
    const reset = e.target.closest('.agg-filter-reset');
    if (!chip && !reset) return;
    if (reset) excluded.clear();
    else {
      const name = chip.dataset.contributor;
      if (excluded.has(name)) excluded.delete(name);
      else excluded.add(name);
    }
    container.querySelectorAll('.agg-chip').forEach((c) => {
      c.setAttribute(
        'aria-pressed',
        String(!excluded.has(c.dataset.contributor))
      );
    });
    if (useUrl) syncUrl(win, excluded);
    render(true);
  });
}
