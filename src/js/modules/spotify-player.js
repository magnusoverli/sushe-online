/**
 * Spotify Miniplayer - API-Only Mode (Enhanced UX)
 * Controls playback on Spotify Connect devices via Web API
 * Features: Smooth animations, adaptive polling, optimistic UI
 */

import { isMobileViewport } from '../utils/viewport.js';
import { updateUserPreferences } from './state-events.js';
import { showToast } from './toast.js';
import { csrfHeaders } from './csrf-headers.js';
import { getDeviceIcon } from '../utils/device-icons.js';
import { createMiniplayerView } from './miniplayer-view.js';
import { bindMiniplayer } from './miniplayer-controls.js';
import { getCurrentUser } from './app-state.js';
import {
  buildPlaybackChangeDetail,
  playbackChangeKey,
} from '../utils/playback-change.js';

// ============ MODULE STATE ============
let currentPlayback = null;
let view;
let unbind;
let previousPlaybackKey = ''; // Last now-playing state reported to the app
let pollInterval = null;
let animationFrameId = null;
let volumeBeforeMute = 50; // Tracks volume before muting for restore
let isSeeking = false;
let isAdjustingVolume = false;
let lastPollTime = 0;
let lastPosition = 0;
let consecutiveErrors = 0;
let isPollingPaused = false;
let isHeadlessMode = false; // True when running without UI (mobile)
let isPremiumRequired = false; // True if user needs Spotify Premium for playback control
let isSpotifyAuthUnavailable = false; // True when Spotify auth is missing/expired
const pendingActions = new Set();

// Polling configuration
const POLL_INTERVAL_PLAYING = 1500; // 1.5s when playing (interpolation fills gaps)
const POLL_INTERVAL_PAUSED = 5000; // 5s when paused
const POLL_INTERVAL_IDLE = 4000; // 4s when no playback
const POLL_INTERVAL_NEAR_END = 300; // 300ms when track is about to end
const POLL_INTERVAL_MOBILE = 3000; // 3s for mobile (balanced responsiveness/battery)
const NEAR_END_THRESHOLD = 5000; // 5 seconds from end
const MAX_CONSECUTIVE_ERRORS = 5;
const BASE_BACKOFF_MS = 1000;
const SPOTIFY_AUTH_ERROR_CODES = new Set([
  'NOT_AUTHENTICATED',
  'TOKEN_EXPIRED',
  'TOKEN_REFRESH_FAILED',
]);

// DOM Elements (cached on init)
let elements = {};

// ============ UTILITY FUNCTIONS ============

/**
 * Calculate backoff time based on consecutive errors
 */
function getBackoffTime() {
  return Math.min(BASE_BACKOFF_MS * Math.pow(2, consecutiveErrors), 30000);
}

/**
 * Emit playback change event for now-playing feature
 * Called when the album, the track or play/pause changes, or playback stops
 */
function emitPlaybackChange(state) {
  const detail = buildPlaybackChangeDetail(state);
  const key = playbackChangeKey(detail);
  if (key === previousPlaybackKey) return;
  previousPlaybackKey = key;
  window.dispatchEvent(new CustomEvent('spotify-playback-change', { detail }));
}

// ============ API FUNCTIONS ============

/**
 * Wrapper for API calls with loading state and error handling
 */
async function apiCall(url, options = {}, actionName = null) {
  if (options.method && options.method !== 'GET') playbackGeneration++;
  if (actionName) {
    pendingActions.add(actionName);
    updateButtonLoadingState(actionName, true);
  }

  try {
    const response = await fetch(url, {
      credentials: 'same-origin',
      ...options,
      headers: { ...options.headers, ...csrfHeaders() },
    });

    if (isPollingPaused) return null;
    if (!response.ok) {
      // Try to parse error response for specific codes
      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        const errorData = await response.json();
        if (isPollingPaused) return null;

        // Handle Premium required - only hide miniplayer for playback state requests
        // Volume/seek on some devices (iPhone) may return 403 but player should stay visible
        if (errorData.code === 'PREMIUM_REQUIRED') {
          if (url === '/api/spotify/playback') {
            // Only disable miniplayer if playback state polling fails (Free user)
            isPremiumRequired = true;
            stopPolling();
            view?.hideMiniplayer();
            console.info(
              'Spotify miniplayer disabled: Premium required for playback control'
            );
          } else {
            // For other actions (volume, seek), just log and continue
            console.debug(
              'Action not supported on this device:',
              url.split('/').pop()
            );
          }
          return null;
        }

        if (
          response.status === 401 &&
          SPOTIFY_AUTH_ERROR_CODES.has(errorData.code)
        ) {
          isSpotifyAuthUnavailable = true;
          stopPolling();
          currentPlayback = null;
          if (!isHeadlessMode) {
            view.showState('not-connected');
          }
          updateUserPreferences({ spotifyAuth: false });
          console.info(
            'Spotify miniplayer disabled: Spotify authentication required'
          );
          return null;
        }

        // Handle no device - not an error, just no active playback
        if (errorData.code === 'NO_DEVICE') {
          return { is_playing: false, device: null, item: null };
        }
      }

      throw new Error(`API error ${response.status}`);
    }

    // Reset error count on success
    consecutiveErrors = 0;

    const contentType = response.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
      return await response.json();
    }
    return { success: true };
  } catch (err) {
    consecutiveErrors++;
    console.error(`API call failed (${url}):`, err);
    return null;
  } finally {
    if (actionName) {
      pendingActions.delete(actionName);
      updateButtonLoadingState(actionName, false);
    }
  }
}

/**
 * Update button loading state
 */
function updateButtonLoadingState(actionName, isLoading) {
  const buttonMap = {
    play: elements.playPauseBtn,
    pause: elements.playPauseBtn,
    next: elements.nextBtn,
    previous: elements.prevBtn,
  };

  const btn = buttonMap[actionName];
  if (!btn) return;

  if (isLoading) {
    btn.classList.add('opacity-50', 'pointer-events-none');
  } else {
    btn.classList.remove('opacity-50', 'pointer-events-none');
  }
}

/**
 * Get current playback state from Spotify API
 */
async function apiGetPlaybackState() {
  return apiCall('/api/spotify/playback');
}

/**
 * Get available devices from Spotify API
 */
async function apiGetDevices() {
  const data = await apiCall('/api/spotify/devices');
  return data?.devices || [];
}

/**
 * Pause playback via API
 */
async function apiPause() {
  const result = await apiCall(
    '/api/spotify/pause',
    { method: 'PUT' },
    'pause'
  );
  return result !== null;
}

/**
 * Resume playback via API
 */
async function apiResume() {
  const result = await apiCall(
    '/api/spotify/resume',
    { method: 'PUT' },
    'play'
  );
  return result !== null;
}

/**
 * Skip to next track via API
 */
async function apiNext() {
  const result = await apiCall('/api/spotify/next', { method: 'POST' }, 'next');
  return result !== null;
}

/**
 * Skip to previous track via API
 */
async function apiPrevious() {
  const result = await apiCall(
    '/api/spotify/previous',
    { method: 'POST' },
    'previous'
  );
  return result !== null;
}

/**
 * Seek to position via API
 */
async function apiSeek(positionMs) {
  const result = await apiCall('/api/spotify/seek', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ position_ms: positionMs }),
  });
  return result !== null;
}

/**
 * Set volume via API
 */
async function apiSetVolume(percent) {
  const result = await apiCall('/api/spotify/volume', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ volume_percent: percent }),
  });
  return result !== null;
}

/**
 * Transfer playback to a device via API
 */
async function apiTransferPlayback(deviceId, play = false) {
  const result = await apiCall('/api/spotify/transfer', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ device_id: deviceId, play }),
  });
  return result !== null;
}

/**
 * Update device name display
 */
function updateDeviceName(device) {
  if (!elements.deviceName) return;
  if (device) {
    elements.deviceName.textContent = device.name || 'Unknown Device';
  } else {
    elements.deviceName.textContent = 'No device';
  }
}

// ============ DEVICE PICKER ============

/**
 * Render the device list dropdown
 */
function renderDeviceList(devices) {
  if (!elements.deviceList) return;

  if (!devices || devices.length === 0) {
    elements.deviceList.innerHTML = `
      <div class="text-center py-4 text-faint text-xs">
        No devices found.<br>
        <span class="text-faint">Open Spotify on a device to see it here.</span>
      </div>
    `;
    return;
  }

  elements.deviceList.innerHTML = devices
    .map(
      (device) => `
      <button 
        class="device-item w-full flex items-center gap-3 px-3 py-2 hover:bg-gray-700 transition-colors ${device.is_active ? 'bg-gray-700' : ''}"
        data-device-id="${device.id}"
        data-device-name="${device.name}"
      >
        <i class="${getDeviceIcon(device.type)} text-sm ${device.is_active ? 'text-green-500' : 'text-gray-400'}"></i>
        <div class="flex-1 text-left">
          <p class="text-sm text-white truncate">${device.name}</p>
          <p class="text-3xs text-faint">${device.type}${device.volume_percent !== undefined ? ` • ${device.volume_percent}%` : ''}</p>
        </div>
        ${device.is_active ? '<i class="fas fa-broadcast-tower text-green-500 text-xs"></i>' : ''}
      </button>
    `
    )
    .join('');

  // Add click handlers
  elements.deviceList.querySelectorAll('.device-item').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const deviceId = btn.dataset.deviceId;
      const deviceName = btn.dataset.deviceName;

      view.showState('loading');
      hideDeviceDropdown();

      const success = await apiTransferPlayback(
        deviceId,
        currentPlayback?.is_playing
      );

      if (isPollingPaused) return;
      if (success) {
        showToast(`Playing on ${deviceName}`, 'success');
        // Immediate poll to update state
        scheduleImmediatePoll();
      } else {
        showToast('Failed to transfer playback', 'error');
        view.showState(currentPlayback ? 'active' : 'inactive');
      }
    });
  });
}

/**
 * Load and show devices
 */
let devicesGeneration = 0;
async function loadDevices() {
  const generation = ++devicesGeneration;
  if (!elements.deviceList) return;

  elements.deviceList.innerHTML = `
    <div class="text-center py-4 text-faint text-xs">
      <i class="fas fa-spinner fa-spin mr-1"></i> Loading devices...
    </div>
  `;

  const devices = await apiGetDevices();
  if (
    generation !== devicesGeneration ||
    elements.deviceDropdown?.classList.contains('hidden')
  )
    return;
  renderDeviceList(devices);
}

/**
 * Toggle device dropdown visibility
 */
function toggleDeviceDropdown() {
  if (!elements.deviceDropdown) return;

  const isHidden = elements.deviceDropdown.classList.contains('hidden');
  if (isHidden) {
    elements.deviceDropdown.classList.remove('hidden');
    elements.deviceBtn?.setAttribute('aria-expanded', 'true');
    loadDevices();
  } else {
    hideDeviceDropdown();
  }
}

/**
 * Hide device dropdown
 */
function hideDeviceDropdown() {
  devicesGeneration++;
  elements.deviceDropdown?.classList.add('hidden');
  elements.deviceBtn?.setAttribute('aria-expanded', 'false');
}

// ============ PROGRESS ANIMATION (requestAnimationFrame) ============

/**
 * Get interpolated position between polls
 */
function getInterpolatedPosition() {
  if (!currentPlayback?.is_playing) return lastPosition;

  const elapsed = Date.now() - lastPollTime;
  const interpolated = lastPosition + elapsed;
  const duration = currentPlayback.item?.duration_ms || 0;

  // Clamp to duration
  return Math.min(interpolated, duration);
}

/**
 * Check if we're near the end of the track
 */
function isNearTrackEnd() {
  if (!currentPlayback?.is_playing) return false;

  const duration = currentPlayback.item?.duration_ms || 0;
  const position = getInterpolatedPosition();

  return duration > 0 && duration - position < NEAR_END_THRESHOLD;
}

/**
 * Animation frame loop for smooth progress updates
 */
function animationLoop() {
  if (!currentPlayback?.is_playing || isSeeking) {
    animationFrameId = null;
    return;
  }

  const position = getInterpolatedPosition();
  const duration = currentPlayback.item?.duration_ms || 0;

  view.updateProgress(position, duration);

  // Check for track end (auto-advance detection)
  if (position >= duration && duration > 0) {
    // Track has ended, poll immediately for next track
    scheduleImmediatePoll();
    animationFrameId = null;
    return;
  }

  // Continue animation
  animationFrameId = requestAnimationFrame(animationLoop);
}

/**
 * Start the animation loop
 */
function startProgressAnimation() {
  if (animationFrameId) return; // Already running
  animationFrameId = requestAnimationFrame(animationLoop);
}

/**
 * Stop the animation loop
 */
function stopProgressAnimation() {
  if (animationFrameId) {
    cancelAnimationFrame(animationFrameId);
    animationFrameId = null;
  }
}

// ============ ADAPTIVE POLLING ============

/**
 * Get appropriate polling interval based on current state
 */
function getPollingInterval() {
  // If we have errors, apply backoff
  if (consecutiveErrors > 0) {
    return getBackoffTime();
  }

  // Mobile/headless mode uses slower polling for battery
  if (isHeadlessMode) {
    return POLL_INTERVAL_MOBILE;
  }

  if (!currentPlayback) {
    return POLL_INTERVAL_IDLE;
  }

  if (!currentPlayback.is_playing) {
    return POLL_INTERVAL_PAUSED;
  }

  // Poll faster when near track end to catch auto-advance
  if (isNearTrackEnd()) {
    return POLL_INTERVAL_NEAR_END;
  }

  return POLL_INTERVAL_PLAYING;
}

/**
 * Schedule an immediate poll (cancels pending poll)
 */
function scheduleImmediatePoll() {
  if (isPollingPaused) return;
  stopPolling();
  pollPlaybackState().then(() => {
    // Resume normal polling after immediate poll
    if (!isPollingPaused) {
      startPolling();
    }
  });
}

/**
 * Poll Spotify API for playback state
 */
let playbackGeneration = 0;
async function pollPlaybackState() {
  const generation = ++playbackGeneration;
  const state = await apiGetPlaybackState();
  if (generation !== playbackGeneration || !getCurrentUser()?.spotifyAuth)
    return;

  // Handle too many errors
  if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
    console.warn(
      `Spotify polling: ${consecutiveErrors} consecutive errors, backing off`
    );
  }

  if (!state || (!state.device && !state.is_playing)) {
    // No active playback
    const hadPlayback = !!currentPlayback;
    currentPlayback = null;
    view?.destroy();

    // Emit playback stopped event
    emitPlaybackChange(null);

    if (!isHeadlessMode) {
      view.showState('inactive');
      stopProgressAnimation();
    }

    if (hadPlayback) {
      restartPollingWithNewInterval();
    }
    return;
  }

  // Detect state changes
  const hadPlayback = !!currentPlayback;
  const wasPlaying = currentPlayback?.is_playing;
  const oldTrackId = currentPlayback?.item?.id;
  const newTrackId = state.item?.id;
  const isTrackChange = oldTrackId && newTrackId && oldTrackId !== newTrackId;

  // Update state
  currentPlayback = state;
  lastPollTime = Date.now();
  lastPosition = state.progress_ms || 0;

  // Emit playback change event (for now-playing feature)
  emitPlaybackChange(state);

  // Log significant events
  if (!hadPlayback && state) {
    console.log(
      'Playback detected on:',
      state.device?.name,
      '- Track:',
      state.item?.name
    );
  } else if (isTrackChange) {
    console.log('Track changed to:', state.item?.name);
  }

  // Skip desktop UI updates in headless mode (mobile)
  if (!isHeadlessMode) {
    // Show active state
    view.showState('active');

    // Update UI (animate if track changed)
    view.updateTrackInfo(state.item, isTrackChange);
    // Skip progress update if user is actively seeking
    if (!isSeeking) {
      view.updateProgress(state.progress_ms, state.item?.duration_ms);
    }
    view.updatePlayPauseIcon(state.is_playing);
    updateDeviceName(state.device);

    // Show/hide volume control based on device support
    view.updateVolumeControlVisibility(state.device);

    // Update volume if available (skip if user is actively adjusting)
    if (state.device?.volume_percent !== undefined) {
      if (elements.volumeSlider && !isAdjustingVolume) {
        elements.volumeSlider.value = state.device.volume_percent;
      }
      view.updateVolumeIcon(state.device.volume_percent);
      // Only update volumeBeforeMute if volume is > 0 (not muted)
      if (state.device.volume_percent > 0) {
        volumeBeforeMute = state.device.volume_percent;
      }
    }

    // Manage progress animation
    if (state.is_playing) {
      startProgressAnimation();
    } else {
      stopProgressAnimation();
    }
  }

  // Adjust polling interval if state changed
  if (wasPlaying !== state.is_playing || !hadPlayback) {
    restartPollingWithNewInterval();
  }
}

/**
 * Start polling for playback state
 */
function startPolling() {
  // Don't poll if playback controls are unavailable for this user.
  if (isPremiumRequired || isSpotifyAuthUnavailable) return;
  if (isPollingPaused) return;
  stopPolling();

  // Immediate poll
  pollPlaybackState();

  // Set up interval
  pollInterval = setInterval(pollPlaybackState, getPollingInterval());
}

/**
 * Restart polling with updated interval
 */
function restartPollingWithNewInterval() {
  if (isPollingPaused || !pollInterval) return;
  stopPolling();
  pollInterval = setInterval(pollPlaybackState, getPollingInterval());
}

/**
 * Stop polling
 */
function stopPolling() {
  if (pollInterval) {
    clearInterval(pollInterval);
    pollInterval = null;
  }
}

// ============ CONTROL HANDLERS ============

/**
 * Handle play/pause action
 */
async function handlePlayPause() {
  if (pendingActions.has('play') || pendingActions.has('pause')) return;

  const isPlaying = currentPlayback?.is_playing;

  // Optimistic UI update
  view.updatePlayPauseIcon(!isPlaying);
  if (currentPlayback) {
    currentPlayback.is_playing = !isPlaying;
  }

  // Start/stop animation based on new state
  if (!isPlaying) {
    lastPollTime = Date.now();
    startProgressAnimation();
  } else {
    stopProgressAnimation();
  }

  const success = isPlaying ? await apiPause() : await apiResume();

  if (isPollingPaused) return;
  if (!success) {
    // Revert on failure
    view.updatePlayPauseIcon(isPlaying);
    if (currentPlayback) {
      currentPlayback.is_playing = isPlaying;
    }
    if (isPlaying) {
      startProgressAnimation();
    } else {
      stopProgressAnimation();
    }
    showToast('Playback control failed', 'error');
  } else {
    // Poll immediately to sync state
    scheduleImmediatePoll();
  }
}

/**
 * Handle next track action
 */
async function handleNext() {
  if (pendingActions.has('next')) return;

  const success = await apiNext();
  if (isPollingPaused) return;
  if (success) {
    // Reset progress immediately for responsive feel
    lastPosition = 0;
    lastPollTime = Date.now();
    view.updateProgress(0, currentPlayback?.item?.duration_ms || 0);

    // Poll immediately for new track info
    scheduleImmediatePoll();
  } else {
    showToast('Failed to skip track', 'error');
  }
}

/**
 * Handle previous track action
 */
async function handlePrevious() {
  if (pendingActions.has('previous')) return;

  const success = await apiPrevious();
  if (isPollingPaused) return;
  if (success) {
    // Reset progress immediately for responsive feel
    lastPosition = 0;
    lastPollTime = Date.now();
    view.updateProgress(0, currentPlayback?.item?.duration_ms || 0);

    // Poll immediately for track info
    scheduleImmediatePoll();
  } else {
    showToast('Failed to skip track', 'error');
  }
}

/**
 * Handle seek action (debounced)
 */
let seekTimeout = null;
async function handleSeek(positionMs) {
  // Optimistic UI update
  lastPosition = positionMs;
  lastPollTime = Date.now();
  view.updateProgress(positionMs, currentPlayback?.item?.duration_ms || 0);

  // Debounce the actual seek
  if (seekTimeout) {
    clearTimeout(seekTimeout);
  }

  seekTimeout = setTimeout(async () => {
    const success = await apiSeek(positionMs);
    seekTimeout = null;

    if (success) {
      // Brief poll to confirm position
      setTimeout(() => scheduleImmediatePoll(), 200);
    }
  }, 75);
}

/**
 * Handle volume change (debounced)
 */
let volumeTimeout = null;
async function handleVolumeChange(percent) {
  // Optimistic UI update
  view.updateVolumeIcon(percent);
  // Track non-zero volume for mute/unmute restore
  if (percent > 0) volumeBeforeMute = percent;

  // Debounce the actual volume change
  if (volumeTimeout) {
    clearTimeout(volumeTimeout);
  }

  volumeTimeout = setTimeout(async () => {
    await apiSetVolume(percent);
    volumeTimeout = null;
  }, 50);
}

/**
 * Handle mute toggle
 */
async function handleMuteToggle() {
  const currentVolume = parseInt(elements.volumeSlider?.value || 50);

  if (currentVolume > 0) {
    // Muting - save current volume before muting
    volumeBeforeMute = currentVolume;
    if (elements.volumeSlider) elements.volumeSlider.value = 0;
    handleVolumeChange(0);
  } else {
    // Unmuting - restore to volume before mute
    const restoreVolume = volumeBeforeMute || 50;
    if (elements.volumeSlider) elements.volumeSlider.value = restoreVolume;
    handleVolumeChange(restoreVolume);
  }
}

// ============ EVENT HANDLERS ============

/**
 * Set up event listeners for miniplayer controls
 */
function setupControls() {
  return bindMiniplayer(elements, {
    active: () => !!currentPlayback,
    duration: () => currentPlayback?.item?.duration_ms || 0,
    toggle: handlePlayPause,
    next: handleNext,
    previous: handlePrevious,
    seek: handleSeek,
    volume: handleVolumeChange,
    mute: handleMuteToggle,
    seeking(value) {
      isSeeking = value;
      if (value) stopProgressAnimation();
      else if (currentPlayback?.is_playing) startProgressAnimation();
    },
    adjusting(value) {
      isAdjustingVolume = value;
    },
    device: toggleDeviceDropdown,
    dismiss: hideDeviceDropdown,
  });
}

// ============ VISIBILITY HANDLING ============

/**
 * Handle visibility changes
 */
function handleVisibilityChange() {
  if (document.hidden) {
    // Tab hidden - pause polling to save resources
    isPollingPaused = true;
    stopPolling();
    stopProgressAnimation();
  } else {
    // Tab visible - resume polling
    isPollingPaused = false;
    startPolling();
  }
}

// ============ PUBLIC API ============

/**
 * Initialize the miniplayer module
 */

export function stopPlaybackTracking() {
  playbackGeneration++;
  isPollingPaused = true;
  clearTimeout(seekTimeout);
  clearTimeout(volumeTimeout);
  hideDeviceDropdown();
  for (const action of pendingActions) updateButtonLoadingState(action, false);
  unbind?.();
  unbind = null;
  isSeeking = isAdjustingVolume = false;
  stopPolling();
  stopProgressAnimation();
  currentPlayback = null;
  view?.destroy();
  emitPlaybackChange(null);
  window.removeEventListener('local-playback-start', stopPlaybackTracking);
  document.removeEventListener('visibilitychange', handleVisibilityChange);
}

export function initMiniplayer() {
  // Only initialize on desktop
  if (isMobileViewport()) {
    return;
  }

  view = createMiniplayerView();
  elements = view.elements;

  if (!elements.container) {
    console.log('Spotify miniplayer: Container not found');
    return;
  }

  // Show the miniplayer container
  elements.container.classList.remove('hidden');

  // Check if user has Spotify connected
  if (isPremiumRequired) return view.hideMiniplayer();
  if (!getCurrentUser()?.spotifyAuth) {
    view.showState('not-connected');
    return;
  }

  // Set up control event listeners
  isHeadlessMode = false;
  unbind?.();
  unbind = setupControls();
  view.showState('loading');

  // Set up visibility change handler
  isPollingPaused = document.hidden;
  window.addEventListener('local-playback-start', stopPlaybackTracking, {
    once: true,
  });
  document.addEventListener('visibilitychange', handleVisibilityChange);

  // Start polling for playback state immediately
  startPolling();
}

/**
 * Initialize headless playback tracking (for mobile)
 * Polls Spotify API without updating desktop UI (keeps the current-track highlight in sync)
 */
export function initPlaybackTracking() {
  // Check if user has Spotify connected
  if (!getCurrentUser()?.spotifyAuth) {
    return;
  }

  isHeadlessMode = true;

  // Set up visibility change handler
  isPollingPaused = document.hidden;
  window.addEventListener('local-playback-start', stopPlaybackTracking, {
    once: true,
  });
  document.addEventListener('visibilitychange', handleVisibilityChange);

  // Start polling for playback state
  console.log('Spotify playback tracking: Starting mobile polling mode');
  startPolling();
}
