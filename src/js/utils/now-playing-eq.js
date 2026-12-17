/**
 * The small three-bar equaliser shown after a picked track while it plays.
 * Lines that may show it carry `data-pick-line`; the now-playing module sets
 * `data-now-playing="playing|paused"` on the line that matches playback.
 */
import { normalizeForMatch } from './normalization.js';

export const NOW_PLAYING_ATTR = 'nowPlaying';

/**
 * @param {'playing'|'paused'|null} [state] - Render it visible in this state;
 *   without a state it stays hidden until its line is marked as playing.
 * @returns {string}
 */
export function renderNowPlayingEq(state = null) {
  const modifier = state ? ` np-eq--on np-eq--${state}` : '';
  return `<span class="np-eq${modifier}" role="img" aria-label="${state === 'paused' ? 'Paused' : 'Now playing'}"><i></i><i></i><i></i></span>`;
}

// Streaming services decorate titles ("Song - Remastered 2011",
// "Song (Live)"); the list stores the plain title.
const TITLE_DECORATION =
  /\s+(?:-\s+.*|[([](?:[^)\]]*\b(?:remaster|live|version|mix|edit|mono|stereo|demo|bonus)\b[^)\]]*)[)\]])$/i;

function comparableTitle(title) {
  return normalizeForMatch(String(title || '').replace(TITLE_DECORATION, ''));
}

/**
 * @param {string} pickTitle - Title as stored in the list
 * @param {string} playingTitle - Title reported by the player
 * @returns {boolean}
 */
export function trackTitlesMatch(pickTitle, playingTitle) {
  const pick = comparableTitle(pickTitle);
  return !!pick && pick === comparableTitle(playingTitle);
}
