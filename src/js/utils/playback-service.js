import { playAudio, stopAudio } from '../modules/my-audio/player.js';
/**
 * Music playback service utilities.
 * Handles opening albums/tracks in music apps, fetching Spotify Connect
 * devices, and playing on a specific device.
 */

import { csrfHeaders } from '../modules/csrf-headers.js';

const APP_FALLBACK_DELAY_MS = 1800;
const SPOTIFY_APP_FALLBACK_DELAY_MS = 2500;

function openWebFallbackInNewTab(webUrl) {
  if (typeof window?.open !== 'function') {
    return;
  }

  const popup = window.open(webUrl, '_blank', 'noopener,noreferrer');
  if (popup && typeof popup.opener !== 'undefined') {
    popup.opener = null;
  }
}

function openNativeAppWithFallback(
  appUrl,
  webUrl,
  fallbackDelayMs = APP_FALLBACK_DELAY_MS
) {
  const hasDocument = typeof document !== 'undefined';
  const hasWindowEvents = typeof window?.addEventListener === 'function';
  const hasFocusApi = hasDocument && typeof document.hasFocus === 'function';

  if (!hasDocument || !hasWindowEvents) {
    window.location.href = appUrl;
    return;
  }

  let appLikelyOpened = false;

  const markOpened = () => {
    appLikelyOpened = true;
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      markOpened();
    }
  };

  const cleanup = () => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('blur', markOpened);
    window.removeEventListener('pagehide', markOpened);
    if (focusProbe !== null) {
      clearInterval(focusProbe);
    }
  };

  const shouldFallbackToWeb = () => {
    if (appLikelyOpened) {
      return false;
    }

    if (document.visibilityState === 'hidden') {
      return false;
    }

    if (hasFocusApi && !document.hasFocus()) {
      return false;
    }

    return true;
  };

  const focusProbe = hasFocusApi
    ? setInterval(() => {
        if (!document.hasFocus()) {
          markOpened();
        }
      }, 100)
    : null;

  const fallbackTimer = setTimeout(() => {
    if (shouldFallbackToWeb()) {
      openWebFallbackInNewTab(webUrl);
    }
    cleanup();
  }, fallbackDelayMs);

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('blur', markOpened);
  window.addEventListener('pagehide', markOpened);

  try {
    window.location.href = appUrl;
  } catch (_err) {
    clearTimeout(fallbackTimer);
    cleanup();
    openWebFallbackInNewTab(webUrl);
  }
}

function openSpotifyAppWithFallback(type, id) {
  openNativeAppWithFallback(
    `spotify:${type}:${id}`,
    `https://open.spotify.com/${type}/${encodeURIComponent(id)}`,
    SPOTIFY_APP_FALLBACK_DELAY_MS
  );
}

function openTidalAppWithFallback(type, id) {
  openNativeAppWithFallback(
    `tidal://${type}/${encodeURIComponent(id)}`,
    `https://listen.tidal.com/${type}/${encodeURIComponent(id)}`
  );
}

function openQobuzAppWithFallback(id) {
  const encodedId = encodeURIComponent(id);
  openNativeAppWithFallback(
    `qobuzapp://album/${encodedId}`,
    `https://play.qobuz.com/album/${encodedId}`
  );
}

function getPlaybackLookupEndpoint(service, type) {
  if (service === 'spotify') return `/api/spotify/${type}`;
  if (service === 'tidal') return `/api/tidal/${type}`;
  if (service === 'qobuz') return '/api/qobuz/album';
  return null;
}

/**
 * Open an album or track in the user's connected music service.
 *
 * @param {string} service - 'spotify', 'tidal', or 'qobuz'
 * @param {'album'|'track'} type - Whether to open an album or track
 * @param {Object} params - Search parameters
 * @param {string} params.artist - Artist name
 * @param {string} params.album - Album name
 * @param {string} [params.albumId] - Canonical SuShe album ID
 * @param {string} [params.releaseDate] - Album release date
 * @param {string} [params.track] - Track name (required when type is 'track')
 * @param {Function} showToast - Function to show toast notifications
 * @returns {Promise<void>}
 */
export async function openInMusicApp(
  service,
  type,
  params,
  showToast,
  fallback = playAudio
) {
  const queryParts = [
    `artist=${encodeURIComponent(params.artist)}`,
    `album=${encodeURIComponent(params.album)}`,
  ];
  if (params.albumId) {
    queryParts.push(`albumId=${encodeURIComponent(params.albumId)}`);
  }
  if (params.releaseDate) {
    queryParts.push(`releaseDate=${encodeURIComponent(params.releaseDate)}`);
  }
  if (type === 'track' && params.track) {
    queryParts.push(`track=${encodeURIComponent(params.track)}`);
  }
  const query = queryParts.join('&');

  const endpoint = getPlaybackLookupEndpoint(service, type);
  if (!endpoint) {
    showToast(`Unsupported music service: ${service}`, 'error');
    return;
  }

  try {
    const r = await fetch(`${endpoint}?${query}`, { credentials: 'include' });
    let data;
    try {
      data = await r.json();
    } catch (_e) {
      throw new Error('Invalid response', { cause: _e });
    }

    if (
      (r.status === 404 || (r.ok && !data.id && !data.error)) &&
      fallback(params.albumId, params.track)
    )
      return;
    if (!r.ok) {
      throw new Error(data.error || 'Request failed');
    }

    if (data.id) {
      stopAudio();
      if (service === 'spotify') {
        openSpotifyAppWithFallback(type, data.id);
      } else if (service === 'tidal') {
        openTidalAppWithFallback(type, data.id);
      } else {
        openQobuzAppWithFallback(data.id);
      }
    } else if (data.error) {
      showToast(data.error, 'error');
    } else {
      const typeLabel = type.charAt(0).toUpperCase() + type.slice(1);
      showToast(`${typeLabel} not found on ${service}`, 'error');
    }
  } catch (err) {
    console.error(`Play ${type} error:`, err);
    showToast(err.message || `Failed to open ${type}`, 'error');
  }
}

/**
 * Fetch the list of available Spotify Connect devices.
 *
 * @returns {Promise<Array>} Array of device objects, or empty array on error.
 */
export async function fetchSpotifyDevices() {
  try {
    const response = await fetch('/api/spotify/devices', {
      credentials: 'include',
    });
    const data = await response.json();
    if (response.ok && data.devices && data.devices.length > 0) {
      return data.devices;
    }
    return [];
  } catch (err) {
    console.error('Failed to fetch Spotify devices:', err);
    return [];
  }
}

/**
 * Play an album on a specific Spotify Connect device.
 *
 * @param {Object} album - Album object with artist and album fields
 * @param {string} deviceId - Spotify Connect device ID
 * @param {Function} showToast - Function to show toast notifications
 * @returns {Promise<void>}
 */
export async function playOnSpotifyDevice(album, deviceId, showToast) {
  showToast('Starting playback...', 'info');

  try {
    // First, search for the album on Spotify to get the ID
    const searchParams = new URLSearchParams({
      artist: album.artist,
      album: album.album,
    });
    if (album.album_id) {
      searchParams.set('albumId', album.album_id);
    }
    if (album.release_date) {
      searchParams.set('releaseDate', album.release_date);
    }

    const searchQuery = searchParams.toString();
    const searchResp = await fetch(`/api/spotify/album?${searchQuery}`, {
      credentials: 'include',
    });
    const searchData = await searchResp.json();

    if (!searchResp.ok || !searchData.id) {
      showToast(searchData.error || 'Album not found on Spotify', 'error');
      return;
    }

    // Now play the album on the device
    const playResp = await fetch('/api/spotify/play', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
      body: JSON.stringify({
        albumId: searchData.id,
        deviceId: deviceId,
      }),
    });

    const playData = await playResp.json();

    if (playResp.ok && playData.success) {
      stopAudio();
      showToast(`Now playing "${album.album}"`, 'success');
    } else {
      showToast(playData.error || 'Failed to start playback', 'error');
    }
  } catch (err) {
    console.error('Spotify Connect playback error:', err);
    showToast('Failed to start playback', 'error');
  }
}
