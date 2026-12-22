import { getCurrentUser } from '../modules/app-state.js';
/**
 * Music service chooser utility.
 * Resolves which music service (Spotify/Tidal/Qobuz) to use based on
 * user preferences and connected services.
 */

/**
 * Choose which music service to use for playback.
 * Qobuz needs no connection. Offer the picker when both or neither of
 * the other services are connected and no usable preference is set.
 *
 * @param {Function} showServicePicker - Function to show service picker UI
 * @returns {Promise<'spotify'|'tidal'|'qobuz'|null>} The chosen service, or null if none available
 */
export function chooseService(showServicePicker) {
  const user = getCurrentUser();
  if (!user) {
    return Promise.resolve(null);
  }

  const spotify = !!user.spotifyAuth;
  const tidal = !!user.tidalAuth;
  const preferred = user.musicService;
  if (preferred === 'qobuz') return Promise.resolve('qobuz');
  if (spotify && (preferred === 'spotify' || !tidal)) {
    return Promise.resolve('spotify');
  }
  if (tidal && (preferred === 'tidal' || !spotify)) {
    return Promise.resolve('tidal');
  }
  return showServicePicker({ spotify, tidal, qobuz: true });
}

// Empty availability also represents albums SuShe hasn't checked yet.
export function albumService(user, album) {
  const available = album?.availability;
  const supports = (service) =>
    !available?.length || available.includes(service);
  const spotify = user?.spotifyAuth && supports('spotify');
  const tidal = user?.tidalAuth && supports('tidal');
  if (user?.musicService === 'qobuz' && supports('qobuz')) return 'qobuz';
  if (user?.musicService === 'tidal' && tidal) return 'tidal';
  if (spotify) return 'spotify';
  if (tidal) return 'tidal';
  return null;
}
