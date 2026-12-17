/**
 * What the Spotify player reports to the rest of the app about playback:
 * the album (row highlight) and the track and play/pause state (the
 * equaliser after a picked track).
 */

/**
 * @param {Object|null} state - Spotify playback state
 * @returns {Object} Detail of the spotify-playback-change event
 */
export function buildPlaybackChangeDetail(state) {
  return {
    spotifyAlbumId: state?.item?.album?.id || null,
    albumName: state?.item?.album?.name || null,
    artistName: state?.item?.artists?.[0]?.name || null,
    trackId: state?.item?.id || null,
    trackName: state?.item?.name || null,
    isPlaying: state?.is_playing || false,
    hasPlayback: !!state,
  };
}

/**
 * Changes only when something listeners show changes, so polling does not
 * re-render on every tick.
 * @param {Object} detail - From buildPlaybackChangeDetail
 * @returns {string}
 */
export function playbackChangeKey(detail) {
  if (!detail?.hasPlayback) return '';
  return [detail.spotifyAlbumId, detail.trackId, detail.isPlaying].join('|');
}
