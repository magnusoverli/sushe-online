/**
 * Markup for the track picker. One renderer serves the desktop popover and
 * the mobile sheet; the variant only changes sizing through CSS.
 */
import { escapeHtml } from '../../utils/html-utils.js';
import {
  TRACK_PICK_SLOTS,
  trackPickLabel,
} from '../../utils/track-pick-rules.js';
import { renderNowPlayingEq } from '../../utils/now-playing-eq.js';
import { resolveTrackTitle } from '../../../../utils/track-reference.mjs';

export const TRACK_PICKER_FILTER_MIN_TRACKS = 13;
const SKELETON_ROWS = 6;
const EMPTY_SLOT_TEXT = {
  primary: 'No first pick',
  secondary: 'No second pick',
};

function eqFor(model, title) {
  if (!title || model.nowPlaying?.title !== title) return '';
  return renderNowPlayingEq(model.nowPlaying.state);
}

function renderSlot(model, slot) {
  const title = model.picks[slot];
  const label = trackPickLabel(slot);
  if (!title) {
    return `<div class="tp-slot tp-slot--empty" data-slot="${slot}"><span class="tp-numeral">${label}</span><span class="tp-slot-name">${EMPTY_SLOT_TEXT[slot]}</span></div>`;
  }
  const name = escapeHtml(title);
  return `<div class="tp-slot" data-slot="${slot}">
    <span class="tp-numeral">${label}</span>
    <span class="tp-name-wrap"><span class="tp-slot-name">${name}</span>${eqFor(model, title)}</span>
    ${model.canPlay ? `<button type="button" class="tp-icon-btn" data-tp-play="${name}" aria-label="Play ${name}"><i class="fas fa-play" aria-hidden="true"></i></button>` : ''}
    <button type="button" class="tp-icon-btn" data-tp-clear="${slot}" aria-label="Remove ${label} pick"><i class="fas fa-times" aria-hidden="true"></i></button>
  </div>`;
}

function renderSlots(model) {
  const canSwap = !!(model.picks.primary || model.picks.secondary);
  return `<div class="tp-slots">
    <div class="tp-slot-list">${TRACK_PICK_SLOTS.map((slot) => renderSlot(model, slot)).join('')}</div>
    <button type="button" class="tp-swap" data-tp-swap ${canSwap ? '' : 'disabled'} aria-label="Swap I and II" title="Swap I and II"><i class="fas fa-arrows-alt-v" aria-hidden="true"></i></button>
  </div>`;
}

function renderChip(row, slot, model) {
  const on = model.picks[slot] === row.title;
  const label = trackPickLabel(slot);
  return `<button type="button" class="tp-chip${on ? ' is-on' : ''}" data-tp-pick="${slot}" aria-pressed="${on}" aria-label="${escapeHtml(row.title)} as ${label}" tabindex="-1">${label}</button>`;
}

function renderRow(row, model) {
  const picked = TRACK_PICK_SLOTS.some(
    (slot) => model.picks[slot] === row.title
  );
  const focused = model.focusedTitle === row.title;
  const name = escapeHtml(row.title);
  return `<div class="tp-row${picked ? ' is-picked' : ''}${focused ? ' is-focused' : ''}" data-tp-row="${name}" role="option" aria-selected="${focused}">
    ${
      model.canPlay
        ? `<button type="button" class="tp-row-play" data-tp-play="${name}" aria-label="Play ${name}" tabindex="-1"><span class="tp-row-number">${escapeHtml(row.number)}</span><i class="fas fa-play" aria-hidden="true"></i></button>`
        : `<span class="tp-row-play"><span class="tp-row-number">${escapeHtml(row.number)}</span></span>`
    }
    <span class="tp-name-wrap tp-row-name"><span class="tp-row-title">${name}</span>${model.localTitles?.has(row.title) ? `<button type="button" data-tp-local="${name}" aria-label="Play ${name} in SuShe" title="Play in SuShe"><i class="fas fa-headphones"></i></button>` : ''}${picked ? eqFor(model, row.title) : ''}</span>
    ${row.duration ? `<span class="tp-row-duration">${escapeHtml(row.duration)}</span>` : ''}
    <span class="tp-chips">${TRACK_PICK_SLOTS.map((slot) => renderChip(row, slot, model)).join('')}</span>
  </div>`;
}

function filterRows(rows, filter) {
  const query = String(filter || '')
    .trim()
    .toLowerCase();
  return query
    ? rows.filter((row) => row.title.toLowerCase().includes(query))
    : rows;
}

function renderFailed(model) {
  const value = (slot) =>
    escapeHtml(
      String(model.rawPicks[slot] || '').match(/^#?(\d+)$/)?.[1] || ''
    );
  return `<div class="tp-failed">
    <p>Couldn't load the track list.</p>
    <button type="button" class="tp-text-btn" data-tp-retry>Retry</button>
    <p class="tp-failed-hint">Or enter track numbers:</p>
    <div class="tp-manual">${TRACK_PICK_SLOTS.map(
      (slot) =>
        `<label class="tp-manual-field"><span class="tp-numeral">${trackPickLabel(slot)}</span><input type="number" inputmode="numeric" min="1" class="tp-manual-input" data-tp-manual="${slot}" value="${value(slot)}" aria-label="Track number for ${trackPickLabel(slot)}"></label>`
    ).join('')}</div>
  </div>`;
}

function renderBody(model) {
  if (model.status === 'loading') {
    return `<div class="tp-rows" aria-busy="true" aria-label="Loading tracks" tabindex="-1">${'<div class="tp-skeleton"></div>'.repeat(SKELETON_ROWS)}</div>`;
  }
  if (model.status === 'failed') return renderFailed(model);
  const filter =
    model.rows.length >= TRACK_PICKER_FILTER_MIN_TRACKS
      ? `<div class="tp-filter"><input type="search" class="tp-filter-input" data-tp-filter value="${escapeHtml(model.filter || '')}" placeholder="Filter ${model.rows.length} tracks" aria-label="Filter tracks"></div>`
      : '';
  const rows = filterRows(model.rows, model.filter);
  return `${filter}<div class="tp-rows" role="listbox" aria-label="Tracks" tabindex="${model.variant === 'popover' ? 0 : -1}">${
    rows.map((row) => renderRow(row, model)).join('') ||
    '<p class="tp-no-match">No tracks match</p>'
  }</div>`;
}

/**
 * @param {Object} model
 * @param {string} model.album - Album title
 * @param {string} model.artist
 * @param {'popover'|'sheet'} model.variant
 * @param {'ready'|'loading'|'failed'} model.status
 * @param {Array<{title: string, number: string, duration: string}>} model.rows
 * @param {{primary: string, secondary: string}} model.picks - Picked titles
 * @param {{primary: string, secondary: string}} model.rawPicks - Stored identifiers
 * @param {{title: string, state: 'playing'|'paused'}|null} model.nowPlaying
 * @param {boolean} model.canPlay
 * @param {string} [model.filter]
 * @param {string} [model.focusedTitle]
 * @returns {string}
 */
export function renderTrackPicker(model) {
  return `<div class="tp-head">
      <div class="tp-head-text"><h3 class="tp-title" id="trackPickerTitle">Pick tracks</h3><p class="tp-subtitle">${escapeHtml(model.album)} · ${escapeHtml(model.artist)}</p></div>
      <button type="button" class="tp-icon-btn tp-close" data-tp-close aria-label="Close"><i class="fas fa-times" aria-hidden="true"></i></button>
    </div>
    ${model.status === 'ready' || model.status === 'failed' ? renderSlots(model) : ''}
    ${renderBody(model)}`;
}

export function filterTrackRows(rows, filter) {
  return filterRows(rows, filter);
}

/**
 * The two picks as compact lines, for the Edit details dialog.
 * @param {Object} item - List item with primary_track, secondary_track, tracks
 * @returns {string}
 */
export function renderTrackPickSummary(item = {}) {
  return TRACK_PICK_SLOTS.map((slot) => {
    const title = resolveTrackTitle(item[`${slot}_track`] || '', item.tracks);
    return `<span class="track-pick-summary-line"><span class="tp-numeral">${trackPickLabel(slot)}</span><span class="track-pick-summary-name${title ? '' : ' is-empty'}">${title ? escapeHtml(title) : 'None'}</span></span>`;
  }).join('');
}
