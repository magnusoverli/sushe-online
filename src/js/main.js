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

function getSidebarWidgetType() {
  const user = getCurrentUser();
  if (user?.tidalAuth && (user.musicService === 'tidal' || !user.spotifyAuth)) {
    return 'tidal';
  }
  // Spotify is also the default when neither service is connected.
  return 'spotify';
}

const loadSpotifyPlayer = () => import('./modules/spotify-player.js');
let widgetGeneration = 0;
async function initSidebarWidget(isMobile) {
  const generation = ++widgetGeneration;
  if (document.body.classList.contains('with-my-audio')) return;
  const widgetType = getSidebarWidgetType();
  const player = await loadSpotifyPlayer();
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
    // Stopping playback can queue a preference change. Keep the async import
    // boundary so the newer refresh can supersede this one before startup.
    const { initMiniplayer, initPlaybackTracking } = await loadSpotifyPlayer();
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
