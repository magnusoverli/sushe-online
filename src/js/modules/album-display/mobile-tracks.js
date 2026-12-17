import { escapeHtmlAttr as escapeHtml } from '../../utils/html-utils.js';
import { renderNowPlayingEq } from '../../utils/now-playing-eq.js';
import { EMPTY_FIELD_CLASS } from './empty-field.js';

const PLAYABLE_CLASSES = ['cursor-pointer', 'active:opacity-70'];
const PICK_PROMPT_TEXT = 'Pick track';

export function getMobileTrackLabel(
  display,
  name,
  { plainNames = false } = {}
) {
  if (!display) return '';
  return plainNames ? name || display : display;
}

/**
 * How one card line reads. A picked track plays when tapped; with no picks at
 * all, an editable card's I line invites a pick instead; an empty line keeps
 * its space so the card layout does not jump.
 */
function trackPresentation(data, prefix, options) {
  const label = getMobileTrackLabel(
    data[`${prefix}TrackDisplay`],
    data[`${prefix}TrackName`],
    options
  );
  const duration = data[`${prefix}TrackDuration`];
  const identifier = (label && data[`${prefix}Track`]) || '';
  const prompt =
    !label &&
    prefix === 'primary' &&
    !!options.editable &&
    !data.secondaryTrackDisplay;
  return {
    label: prompt ? PICK_PROMPT_TEXT : label,
    title: label ? data[`${prefix}TrackName`] || label : '',
    duration: duration ? `(${duration})` : '',
    identifier,
    playable: Boolean(identifier),
    prompt,
    empty: !label && !prompt,
  };
}

function renderTrack(data, prefix, options) {
  const secondary = prefix === 'secondary';
  const track = trackPresentation(data, prefix, options);
  const playable = options.editable && track.playable;
  const actionAttrs = options.editable
    ? ` data-track-play-btn="${playable ? 'true' : ''}" data-track-identifier="${escapeHtml(track.identifier)}" data-track-pick-prompt="${track.prompt ? 'true' : ''}"`
    : '';
  const classes = [
    'mobile-track-row flex items-center',
    playable || track.prompt ? PLAYABLE_CLASSES.join(' ') : '',
    track.empty ? 'invisible' : '',
  ]
    .filter(Boolean)
    .join(' ');
  // The marker matches the width of the row icons above it.
  return `<div class="${classes}" data-pick-line="${prefix}" data-pick-title="${escapeHtml(track.title)}"${actionAttrs}>
    <span class="text-[12px] text-green-400 flex min-w-0 w-full">
      <span data-track-marker class="inline-block w-[11.25px] text-center mr-1 shrink-0 text-2xs font-semibold font-serif"${track.prompt ? ' hidden' : ''}>${secondary ? 'II' : 'I'}:</span>
      <span class="track-name-wrap"><span data-field="${secondary ? 'secondary-' : ''}track-mobile-text" class="truncate min-w-0${track.prompt ? ` ${EMPTY_FIELD_CLASS}` : ''}">${escapeHtml(track.label)}</span>${renderNowPlayingEq()}</span>
      <span data-field="${prefix}-track-mobile-duration" class="shrink-0 ml-auto pl-1 tabular-nums"${track.duration ? '' : ' hidden'}>${escapeHtml(track.duration)}</span>
    </span>
  </div>`;
}

export function renderMobileTracks(data, options) {
  return (
    renderTrack(data, 'primary', options) +
    renderTrack(data, 'secondary', options)
  );
}

function updateTrack(text, data, prefix, options) {
  if (!text) return;
  const line = text.closest('[data-pick-line]');
  const editable = line?.hasAttribute('data-track-pick-prompt') ?? false;
  const track = trackPresentation(data, prefix, { ...options, editable });
  text.textContent = track.label;
  for (const name of EMPTY_FIELD_CLASS.split(' '))
    text.classList.toggle(name, track.prompt);
  const duration = line.querySelector(
    `[data-field="${prefix}-track-mobile-duration"]`
  );
  duration.textContent = track.duration;
  duration.hidden = !track.duration;
  const marker = line.querySelector('[data-track-marker]');
  if (marker) marker.hidden = track.prompt;
  line.dataset.pickTitle = track.title;
  line.classList.toggle('invisible', track.empty);

  if (!editable) return;
  line.dataset.trackPlayBtn = track.playable ? 'true' : '';
  line.dataset.trackIdentifier = track.identifier;
  line.dataset.trackPickPrompt = track.prompt ? 'true' : '';
  for (const name of PLAYABLE_CLASSES)
    line.classList.toggle(name, track.playable || track.prompt);
}

export function updateMobileTracks(cache, data, options) {
  updateTrack(cache.trackText, data, 'primary', options);
  updateTrack(cache.secondaryTrackText, data, 'secondary', options);
}

/**
 * Bind once, including empty lines: picks and card indices change in place.
 * A picked line plays its track; the "Pick track" line opens the picker.
 */
export function attachMobileTrackPlayback(card, playTrack, openPicker = null) {
  for (const row of card.querySelectorAll('[data-track-play-btn]')) {
    const handleEvent = (event) => {
      const isPrompt = row.dataset.trackPickPrompt === 'true' && openPicker;
      if (row.dataset.trackPlayBtn !== 'true' && !isPrompt) return;
      event.stopPropagation();
      if (event.type !== 'click') return;
      event.preventDefault();
      const index = Number(card.dataset.index);
      if (isPrompt) openPicker(index);
      else playTrack(index, row.dataset.trackIdentifier);
    };
    row.addEventListener('touchstart', handleEvent, { passive: true });
    row.addEventListener('touchend', handleEvent, { passive: true });
    row.addEventListener('click', handleEvent);
  }
}
