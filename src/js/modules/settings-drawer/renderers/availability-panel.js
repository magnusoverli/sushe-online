import { renderAvailabilityStatsGrid, jobProgress } from './admin-metrics.js';
export { renderAvailabilityStatsGrid };

export function renderAvailabilityPanel(payload = {}) {
  return `
    <div class="settings-group">
      <h3 class="settings-group-title">Album availability</h3>
      <div class="settings-group-content">
        <div id="availabilityStats" class="mb-4">
          ${renderAvailabilityStatsGrid(payload.stats)}
        </div>
        <div class="settings-row">
          <div class="settings-row-label">
            <label class="settings-label">Resolve streaming availability</label>
            <p class="settings-description">Resolve album-level availability for Spotify, iTunes, Qobuz, Tidal, and Bandcamp via Odesli, MusicBrainz, and exact-UPC iTunes lookup. Paced by external rate limits, so a full run can take a while. Already-resolved albums are skipped.</p>
          </div>
          <div class="settings-row-control">
            <button id="resolveAvailabilityBtn" class="settings-button">Resolve missing</button>
            <button id="reresolveAvailabilityBtn" class="settings-button" title="Re-resolve all albums, including already-resolved ones (non-destructive)">Re-resolve all</button>
            <button id="stopAvailabilityBtn" class="settings-button settings-button-danger hidden">Stop</button>
          </div>
        </div>
        <div id="availabilityProgress" class="hidden mt-4">
          <div class="flex justify-between text-sm text-gray-400 mb-1">
            <span id="availabilityProgressLabel">Resolving...</span>
            <span id="availabilityProgressPercent">0%</span>
          </div>
          ${jobProgress('availability', 'Streaming availability')}
        </div>
        <div id="availabilityResult" class="hidden mt-4 settings-description">
          <div id="availabilityResultText"></div>
        </div>
      </div>
    </div>
  `;
}
