import { escapeHtmlAttr as escapeHtml } from '../../utils/html-utils.js';

const PLAYABLE_CLASSES = ['cursor-pointer', 'active:opacity-70'];

export function getMobileTrackLabel(
  display,
  name,
  { plainNames = false } = {}
) {
  if (!display) return '';
  return plainNames ? name || display : display;
}

function trackPresentation(data, prefix, options) {
  const label = getMobileTrackLabel(
    data[`${prefix}TrackDisplay`],
    data[`${prefix}TrackName`],
    options
  );
  const duration = data[`${prefix}TrackDuration`];
  const identifier = (label && data[`${prefix}Track`]) || '';
  return {
    label,
    duration: duration ? `(${duration})` : '',
    identifier,
    playable: Boolean(identifier),
  };
}

function renderTrack(data, prefix, options) {
  const secondary = prefix === 'secondary';
  const track = trackPresentation(data, prefix, options);
  const playable = options.editable && track.playable;
  const playbackAttrs = options.editable
    ? ` data-track-play-btn="${playable ? 'true' : ''}" data-track-identifier="${escapeHtml(track.identifier)}"`
    : '';
  // The marker matches the width of the row icons above it.
  return `<div class="mobile-track-row flex items-center ${playable ? PLAYABLE_CLASSES.join(' ') : ''}"${playbackAttrs}>
    <span class="text-[12px] text-green-400 flex min-w-0 w-full">
      <span class="inline-block w-[11.25px] text-center mr-1 shrink-0 text-2xs font-semibold font-serif">${secondary ? 'II' : 'I'}:</span>
      <span data-field="${secondary ? 'secondary-' : ''}track-mobile-text" class="truncate flex-1 min-w-0">${escapeHtml(track.label)}</span>
      <span data-field="${prefix}-track-mobile-duration" class="shrink-0 ml-1 tabular-nums"${track.duration ? '' : ' hidden'}>${escapeHtml(track.duration)}</span>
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
  const track = trackPresentation(data, prefix, options);
  text.textContent = track.label;
  const duration = text.parentElement.querySelector(
    `[data-field="${prefix}-track-mobile-duration"]`
  );
  duration.textContent = track.duration;
  duration.hidden = !track.duration;

  const button = text.closest('[data-track-play-btn]');
  if (!button) return;
  button.dataset.trackPlayBtn = track.playable ? 'true' : '';
  button.dataset.trackIdentifier = track.identifier;
  for (const name of PLAYABLE_CLASSES)
    button.classList.toggle(name, track.playable);
}

export function updateMobileTracks(cache, data, options) {
  updateTrack(cache.trackText, data, 'primary', options);
  updateTrack(cache.secondaryTrackText, data, 'secondary', options);
}

// Bind once, including empty slots. Picks and card indices can both change in place.
export function attachMobileTrackPlayback(card, playTrack) {
  for (const row of card.querySelectorAll('[data-track-play-btn]')) {
    const handleEvent = (event) => {
      if (row.dataset.trackPlayBtn !== 'true') return;
      event.stopPropagation();
      if (event.type !== 'click') return;
      event.preventDefault();
      playTrack(Number(card.dataset.index), row.dataset.trackIdentifier);
    };
    row.addEventListener('touchstart', handleEvent, { passive: true });
    row.addEventListener('touchend', handleEvent, { passive: true });
    row.addEventListener('click', handleEvent);
  }
}
