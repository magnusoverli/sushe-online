import { isAlbumMatchingPlayback } from './playback-utils.js';
import { trackTitlesMatch } from '../utils/now-playing-eq.js';

export const NOW_PLAYING_ROW_CLASS = 'album-row--now-playing';
const NOW_PLAYING_ROW_SELECTOR = [
  '.album-rows-container > .album-row',
  '.mobile-album-list .album-card.album-row',
].join(', ');

function asString(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

export function normalizeSpotifyAlbumId(value) {
  const raw = asString(value);
  if (!raw) return '';

  const urlMatch = raw.match(/open\.spotify\.com\/album\/([^/?#]+)/i);
  if (urlMatch) return urlMatch[1];

  const uriMatch = raw.match(/^spotify:album:([^\s]+)$/i);
  if (uriMatch) return uriMatch[1];

  const prefixedMatch = raw.match(/^spotify-([^\s]+)$/i);
  if (prefixedMatch) return prefixedMatch[1];

  return raw;
}

export function albumMatchesPlayback(album, playback) {
  if (!album || !playback || playback.hasPlayback === false) return false;

  if (playback.localAlbumId)
    return playback.localAlbumId === (album.album_id ?? album.albumId);

  const playingSpotifyAlbumId = normalizeSpotifyAlbumId(
    playback.spotifyAlbumId || playback.albumId || playback.album_id
  );
  const listSpotifyAlbumId = normalizeSpotifyAlbumId(
    album.spotifyAlbumId ||
      album.spotify_album_id ||
      album.album_id ||
      album.albumId
  );

  if (
    playingSpotifyAlbumId &&
    listSpotifyAlbumId &&
    playingSpotifyAlbumId === listSpotifyAlbumId
  ) {
    return true;
  }

  return isAlbumMatchingPlayback(
    album,
    playback.albumName,
    playback.artistName
  );
}

/**
 * @param {Object} playback - Playback change detail
 * @returns {'playing'|'paused'}
 */
function playbackState(playback) {
  return playback?.isPlaying ? 'playing' : 'paused';
}

/**
 * Which picked track, if any, is the one playing.
 * @param {Object} album - List item
 * @param {string[]} titles - Picked track titles
 * @param {Object} playback - Playback change detail
 * @returns {{title: string, state: 'playing'|'paused'}|null}
 */
export function findPlayingPick(album, titles, playback) {
  if (!playback?.trackName || !albumMatchesPlayback(album, playback))
    return null;
  const title = (titles || []).find((candidate) =>
    trackTitlesMatch(candidate, playback.trackName)
  );
  return title ? { title, state: playbackState(playback) } : null;
}

export function createNowPlayingRowHighlight(deps = {}) {
  const doc = deps.doc || (typeof document !== 'undefined' ? document : null);
  const win = deps.win || (typeof window !== 'undefined' ? window : null);
  const getListData = deps.getListData || (() => []);
  const getCurrentList = deps.getCurrentList || (() => null);

  let currentPlayback = null;
  let initialized = false;

  function getRows() {
    const container = doc?.getElementById?.('albumContainer');
    if (!container?.querySelectorAll) return [];

    return Array.from(container.querySelectorAll(NOW_PLAYING_ROW_SELECTOR));
  }

  // Picked-track lines (desktop cell, mobile card) show the equaliser.
  function setPickLineState(row, isNowPlaying, playback) {
    for (const line of row.querySelectorAll?.('[data-pick-line]') || []) {
      const playing =
        isNowPlaying &&
        !!playback?.trackName &&
        trackTitlesMatch(line.dataset.pickTitle, playback.trackName);
      if (playing) line.dataset.nowPlaying = playbackState(playback);
      else delete line.dataset.nowPlaying;
    }
  }

  function setRowState(row, isNowPlaying, playback = null) {
    row.classList.toggle(NOW_PLAYING_ROW_CLASS, isNowPlaying);
    setPickLineState(row, isNowPlaying, playback);

    if (isNowPlaying) {
      row.dataset.nowPlaying = 'true';
      return;
    }

    delete row.dataset.nowPlaying;
  }

  function apply(playback = currentPlayback) {
    const rows = getRows();
    if (rows.length === 0) return;

    const albums = getListData(getCurrentList()) || [];

    rows.forEach((row) => {
      const index = Number.parseInt(row.dataset.index || '', 10);
      const album = Number.isNaN(index) ? null : albums[index];
      setRowState(row, albumMatchesPlayback(album, playback), playback);
    });
  }

  function clear() {
    getRows().forEach((row) => setRowState(row, false));
  }

  function handlePlaybackChange(event) {
    currentPlayback = event?.detail || null;
    apply(currentPlayback);
  }

  function initialize() {
    if (initialized || !win?.addEventListener) return;

    initialized = true;
    win.addEventListener('spotify-playback-change', handlePlaybackChange);
    apply();
  }

  function destroy() {
    if (!initialized || !win?.removeEventListener) return;

    win.removeEventListener('spotify-playback-change', handlePlaybackChange);
    initialized = false;
    currentPlayback = null;
    clear();
  }

  return {
    initialize,
    destroy,
    apply,
    clear,
    handlePlaybackChange,
    getPickPlayback: (album, titles) =>
      findPlayingPick(album, titles, currentPlayback),
  };
}
