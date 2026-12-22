import { formatTime } from '../utils/time-utils.js';
export function createMiniplayerView() {
  let previousTrackId = null;
  const elements = {
    container: document.getElementById('spotifyMiniplayer'),
    notConnected: document.getElementById('miniplayerNotConnected'),
    inactive: document.getElementById('miniplayerInactive'),
    active: document.getElementById('miniplayerActive'),
    loading: document.getElementById('miniplayerLoading'),
    art: document.getElementById('miniplayerArt'),
    artImg: document.querySelector('#miniplayerArt img'),
    track: document.getElementById('miniplayerTrack'),
    artist: document.getElementById('miniplayerArtist'),
    progress: document.getElementById('miniplayerProgress'),
    timeElapsed: document.getElementById('miniplayerTimeElapsed'),
    timeTotal: document.getElementById('miniplayerTimeTotal'),
    prevBtn: document.getElementById('miniplayerPrev'),
    playPauseBtn: document.getElementById('miniplayerPlayPause'),
    nextBtn: document.getElementById('miniplayerNext'),
    muteBtn: document.getElementById('miniplayerMute'),
    volumeSlider: document.getElementById('miniplayerVolume'),
    volumeRow: document.getElementById('miniplayerVolumeRow'),
    deviceBtn: document.getElementById('miniplayerDeviceBtn'),
    deviceDropdown: document.getElementById('miniplayerDeviceDropdown'),
    deviceList: document.getElementById('miniplayerDeviceList'),
    closeBtn: document.getElementById('miniplayerClose'),
    currentDevice: document.getElementById('miniplayerCurrentDevice'),
    deviceName: document.getElementById('miniplayerDeviceName'),
  };

  /**
   * Show a specific state view in the miniplayer
   */
  function showState(state) {
    if (!elements.container) return;

    // Hide all states
    elements.notConnected?.classList.add('hidden');
    elements.inactive?.classList.add('hidden');
    elements.active?.classList.add('hidden');
    elements.loading?.classList.add('hidden');

    // Show requested state
    switch (state) {
      case 'not-connected':
        elements.notConnected?.classList.remove('hidden');
        break;
      case 'inactive':
        elements.inactive?.classList.remove('hidden');
        break;
      case 'active':
        elements.active?.classList.remove('hidden');
        break;
      case 'loading':
        elements.loading?.classList.remove('hidden');
        break;
    }
  }

  /**
   * Hide the miniplayer entirely (e.g., when Premium is required)
   */
  function hideMiniplayer() {
    if (elements.container) {
      elements.container.classList.add('hidden');
    }
  }

  /**
   * Update the progress bar UI (called from animation frame)
   */
  function updateProgress(position, duration) {
    if (!elements.progress || !duration) return;

    const value = Math.min((position / duration) * 1000, 1000);
    elements.progress.value = value;
    // Update CSS variable for Webkit fill effect
    elements.progress.style.setProperty('--progress', `${value / 10}%`);

    if (elements.timeElapsed) {
      elements.timeElapsed.textContent = formatTime(position);
    }
    if (elements.timeTotal) {
      elements.timeTotal.textContent = formatTime(duration);
    }
  }

  /**
   * Update the play/pause button icon
   */
  function updatePlayPauseIcon(isPlaying) {
    if (!elements.playPauseBtn) return;
    const icon = elements.playPauseBtn.querySelector('i');
    if (icon) {
      icon.className = isPlaying
        ? 'fas fa-pause text-sm'
        : 'fas fa-play text-sm';
    }
    // Lets the footer pause its now-playing bars with playback.
    if (elements.container) {
      elements.container.dataset.playing = String(Boolean(isPlaying));
    }
  }

  /**
   * Update the volume icon based on level
   */
  function updateVolumeIcon(volume) {
    if (!elements.muteBtn) return;
    const icon = elements.muteBtn.querySelector('i');
    if (icon) {
      if (volume === 0) {
        icon.className = 'fas fa-volume-mute text-xs';
      } else if (volume < 50) {
        icon.className = 'fas fa-volume-down text-xs';
      } else {
        icon.className = 'fas fa-volume-up text-xs';
      }
    }
  }

  /**
   * Show/hide volume control based on device support
   */
  function updateVolumeControlVisibility(device) {
    if (!elements.volumeRow) return;

    // Show volume control if device supports it (or if unknown, default to showing)
    const supportsVolume = device?.supports_volume !== false;

    if (supportsVolume) {
      elements.volumeRow.classList.remove('hidden');
    } else {
      elements.volumeRow.classList.add('hidden');
    }
  }

  /**
   * Update track info display with optional animation
   */
  function updateTrackInfo(track, animate = false) {
    if (!track) {
      if (elements.track) elements.track.textContent = 'No track';
      if (elements.artist) elements.artist.textContent = '—';
      if (elements.artImg) {
        elements.artImg.classList.add('hidden');
        elements.artImg.src = '';
      }
      previousTrackId = null;
      return;
    }

    const trackId = track.id || `${track.name}-${track.artists?.[0]?.name}`;
    const isNewTrack = previousTrackId && previousTrackId !== trackId;
    previousTrackId = trackId;

    // Apply animation class if this is a track change
    if (animate && isNewTrack) {
      animateTrackChange();
    }

    if (elements.track) {
      elements.track.textContent = track.name || 'Unknown';
    }

    if (elements.artist) {
      const artists =
        track.artists?.map((a) => a.name).join(', ') || 'Unknown Artist';
      elements.artist.textContent = artists;
    }

    // Update album art
    const albumImage =
      track.album?.images?.[0]?.url || track.album?.images?.[1]?.url;
    if (albumImage && elements.artImg) {
      // Preload new image before showing
      if (elements.artImg.getAttribute('src') !== albumImage) {
        elements.artImg.classList.add('hidden');
        const img = new Image();
        img.onload = () => {
          if (elements.artImg && previousTrackId === trackId) {
            elements.artImg.src = albumImage;
            elements.artImg.classList.remove('hidden');
          }
        };
        img.src = albumImage;
      } else {
        elements.artImg.classList.remove('hidden');
      }
    } else if (elements.artImg) {
      elements.artImg.classList.add('hidden');
    }
  }

  /**
   * Animate track change with fade effect
   */
  function animateTrackChange() {
    const trackInfo = elements.track?.parentElement;
    const artContainer = elements.art;

    if (trackInfo) {
      trackInfo.classList.add('track-change-animation');
      setTimeout(() => {
        trackInfo.classList.remove('track-change-animation');
      }, 300);
    }

    if (artContainer) {
      artContainer.classList.add('art-change-animation');
      setTimeout(() => {
        artContainer.classList.remove('art-change-animation');
      }, 300);
    }
  }

  return {
    elements,
    showState,
    hideMiniplayer,
    updateProgress,
    updatePlayPauseIcon,
    updateVolumeIcon,
    updateTrackInfo,
    updateVolumeControlVisibility,
    destroy() {
      previousTrackId = null;
    },
  };
}
