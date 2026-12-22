// Must stay first: publishes page data (currentUser, csrfToken, ...) before
// any other module runs.
import './modules/app-page-data.js';
import { isMobileViewport, onViewportChange } from './utils/viewport.js';
import './app.js';
import { initializeAudio } from './modules/my-audio/player.js';
import { scheduleDeferredStartup } from './modules/post-render-scheduler.js';
import { stateEvents } from './modules/state-events.js';
import { getCurrentUser } from './modules/app-state.js';

initializeAudio();

/**
 * Determine which sidebar widget to show based on user's music service preference
 * and which services they have connected.
 *
 * Logic:
 * - If user has set a default music service preference, show that service's widget
 * - If no preference ("ask each time"), show widget for whichever service is connected
 * - If both connected and no preference, prefer Spotify (has richer functionality)
 * - If neither connected, show Spotify widget (with "Connect" prompt)
 */
function getSidebarWidgetType() {
  const user = getCurrentUser();
  if (!user) return 'spotify'; // Fallback

  const hasSpotify = !!user.spotifyAuth;
  const hasTidal = !!user.tidalAuth;
  const preference = user.musicService; // 'spotify', 'tidal', or null/"" for "ask each time"

  // If user has explicitly set a preference, honor it
  if (preference === 'tidal' && hasTidal) {
    return 'tidal';
  }
  if (preference === 'spotify' && hasSpotify) {
    return 'spotify';
  }

  // No preference set - show widget for connected service
  // Prefer Spotify if both connected (richer functionality)
  if (hasSpotify) {
    return 'spotify';
  }
  if (hasTidal) {
    return 'tidal';
  }

  // Neither connected - default to Spotify widget (will show connect prompt)
  return 'spotify';
}

/**
 * Initialize the appropriate sidebar widget based on user preference
 */
let widgetGeneration = 0;
async function initSidebarWidget(isMobile) {
  const generation = ++widgetGeneration;
  if (document.body.classList.contains('with-my-audio')) return;
  const widgetType = getSidebarWidgetType();
  const player = await import('./modules/spotify-player.js');
  if (generation !== widgetGeneration) return;
  player.stopPlaybackTracking();

  if (widgetType === 'tidal') {
    const { initTidalWidget } = await import('./modules/tidal-widget.js');
    if (generation !== widgetGeneration) return;
    // Hide Spotify miniplayer, show Tidal widget
    const spotifyMiniplayer = document.getElementById('spotifyMiniplayer');
    if (spotifyMiniplayer) {
      spotifyMiniplayer.classList.add('hidden');
    }
    initTidalWidget();
  } else {
    const { initMiniplayer, initPlaybackTracking } =
      await import('./modules/spotify-player.js');
    if (generation !== widgetGeneration) return;
    // Hide Tidal widget, show Spotify miniplayer
    const tidalWidget = document.getElementById('tidalWidget');
    if (tidalWidget) {
      tidalWidget.classList.add('hidden');
    }
    if (isMobile) {
      // Mobile: headless playback tracking only (for now-playing feature)
      initPlaybackTracking();
    } else {
      // Desktop: full miniplayer UI + polling
      initMiniplayer();
    }
  }
}

// Initialize music service widgets when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  const refreshWidget = () =>
    initSidebarWidget(isMobileViewport()).catch((error) =>
      console.warn('Failed to refresh sidebar widget:', error)
    );
  stateEvents.subscribe(
    [
      'preference:musicService',
      'preference:spotifyAuth',
      'preference:tidalAuth',
    ],
    refreshWidget
  );
  window.addEventListener('local-playback-start', () => {
    widgetGeneration++;
  });
  window.addEventListener('local-playback-stop', refreshWidget);
  onViewportChange(refreshWidget);

  scheduleDeferredStartup(
    () => {
      initSidebarWidget(isMobileViewport()).catch((error) => {
        console.warn('Failed to initialize sidebar widget:', error);
      });
    },
    { immediateOnInteraction: true }
  );
});
