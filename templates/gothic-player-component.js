/**
 * Gothic Precision footer shared by Spotify Connect and My Audio.
 */
const { gothicIcon } = require('./gothic-icons');

const gothicPlayerComponent = () => `
  <footer id="spotifyMiniplayer" class="g-player spotify-miniplayer hidden" aria-label="Spotify player">
    <div class="g-player-rail" aria-hidden="true"><span class="g-player-rail-line"></span><span class="g-player-rail-gem-fill"></span><span class="g-player-rail-gems"></span></div>
    <div id="miniplayerNotConnected" class="g-player-state">
      <span class="g-player-note">Control Spotify playback from here.</span>
      <a href="#" data-app-action="open-settings" data-settings-target="integrations" class="g-btn g-btn-outline g-btn-hex-wide">Connect Spotify</a>
    </div>

    <div id="miniplayerPremiumRequired" class="g-player-state hidden">
      <span class="g-player-note">Spotify Premium is required for playback.</span>
    </div>

    <div id="miniplayerInactive" class="g-player-state hidden">
      <span class="g-player-note">Spotify is connected. Start playing on any device to control it here.</span>
    </div>

    <div id="miniplayerLoading" class="g-player-state hidden">
      <i class="fas fa-spinner fa-spin" aria-hidden="true"></i>
    </div>

    <div id="miniplayerActive" class="g-player-active hidden">
      <div class="g-player-now">
        <div id="miniplayerArt" class="g-player-art">
          <img src="" alt="" class="hidden">
        </div>
        <div class="g-player-meta">
          <p class="g-player-kicker"><span class="np-eq np-eq--on" aria-hidden="true"><i></i><i></i><i></i></span>Now playing</p>
          <p id="miniplayerTrack" class="g-player-track">No track</p>
          <p id="miniplayerArtist" class="g-player-artist">—</p>
        </div>
      </div>

      <div class="g-player-center">
        <div class="g-player-controls">
          <button id="miniplayerPrev" type="button" class="g-player-skip" title="Previous" aria-label="Previous">
            ${gothicIcon('prev', { size: 16 })}
          </button>
          <button id="miniplayerPlayPause" type="button" class="g-player-play g-btn-hex" title="Play/Pause" aria-label="Play or pause">
            <i class="fas fa-play text-sm"></i>
          </button>
          <button id="miniplayerNext" type="button" class="g-player-skip" title="Next" aria-label="Next">
            ${gothicIcon('next', { size: 16 })}
          </button>
        </div>
        <div class="g-player-progress">
          <span id="miniplayerTimeElapsed" class="g-player-time">0:00</span>
          <input id="miniplayerProgress" type="range" min="0" max="1000" value="0" class="miniplayer-progress" aria-label="Seek">
          <span id="miniplayerTimeTotal" class="g-player-time">0:00</span>
        </div>
      </div>

      <div class="g-player-side">
        <div id="miniplayerVolumeRow" class="g-player-volume">
          <button id="miniplayerMute" type="button" class="g-player-skip" title="Mute" aria-label="Mute">
            <i class="fas fa-volume-up text-xs"></i>
          </button>
          <input id="miniplayerVolume" type="range" min="0" max="100" value="50" aria-label="Volume">
        </div>
        <button id="miniplayerClose" type="button" class="g-btn g-btn-hex-wide g-btn-outline" aria-label="Close player" title="Close player">
          <i class="fas fa-headphones" aria-hidden="true"></i><span>My Audio</span><i class="fas fa-times" aria-hidden="true"></i>
        </button>
        <div id="miniplayerCurrentDevice" class="g-player-device relative">
          <button id="miniplayerDeviceBtn" type="button" class="g-btn g-btn-hex-wide g-btn-outline" title="Change device" aria-haspopup="true" aria-expanded="false">
            ${gothicIcon('device', { size: 14 })}
            <span id="miniplayerDeviceName">Listening on...</span>
            ${gothicIcon('chevronDown', { size: 12 })}
          </button>
          <div id="miniplayerDeviceDropdown" class="g-popover g-player-devices hidden">
            <div class="g-popover-head">Connect to a device</div>
            <div id="miniplayerDeviceList" class="max-h-48 overflow-y-auto py-1">
              <div class="text-center py-4 text-faint text-xs">
                <i class="fas fa-spinner fa-spin mr-1"></i> Loading devices...
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </footer>
`;

module.exports = { gothicPlayerComponent };
