import { renderSummaryConfig } from './summary-config-renderer.js';
import { renderAvailabilityPanel } from './availability-panel.js';
import {
  renderSummaryStats,
  renderImageStats,
  jobProgress,
} from './admin-metrics.js';

export function renderJobs(data) {
  return `<!-- Album Summaries -->
<div class="settings-group">
  <h3 class="settings-group-title">Album summaries</h3>
  <div class="settings-group-content">
    <div id="albumSummaryStats" class="mb-4">
      ${renderSummaryStats(data.summaryStats?.stats)}
    </div>
    <div class="settings-row">
      <div class="settings-row-label">
        <label class="settings-label">Fetch Album Summaries</label>
        <p class="settings-description">Fetch missing descriptions or replace every summary. Regeneration uses additional API credits.</p>
      </div>
      <div class="flex gap-2">
        <button id="fetchAlbumSummariesBtn" class="settings-button">Fetch Missing</button>
        <button id="regenerateAllSummariesBtn" class="settings-button" title="Regenerate all summaries (including existing ones)">Regenerate All</button>
        <button id="stopAlbumSummariesBtn" class="settings-button settings-button-danger hidden">Stop</button>
      </div>
    </div>
    <details class="settings-disclosure" id="settings-summary-model"><summary>Summary settings</summary>${renderSummaryConfig()}</details>
    <div id="albumSummaryProgress" class="hidden mt-4">
      ${jobProgress('albumSummary', 'Album summaries')}
      <div id="albumSummaryProgressText" class="text-sm text-gray-400"></div>
    </div>
  </div>
</div>

<!-- Album Images -->
<div class="settings-group">
  <h3 class="settings-group-title">Album images</h3>
  <div class="settings-group-content">
    <div id="albumImageStats" class="mb-4">
      ${renderImageStats(data.imageStats?.stats)}
    </div>
    <div class="settings-row">
      <div class="settings-row-label">
        <label class="settings-label">Refetch Album Images</label>
        <p class="settings-description">Re-download cover art from external sources (Cover Art Archive, iTunes) and process at 512x512 quality. Skips albums with 512x512+ images or >= 100KB.</p>
      </div>
      <div class="flex gap-2">
        <button id="refetchAlbumImagesBtn" class="settings-button">Refetch Images</button>
        <button id="stopRefetchImagesBtn" class="settings-button settings-button-danger hidden">Stop</button>
      </div>
    </div>
    <div id="imageRefetchProgress" class="hidden mt-4">
      <div class="flex justify-between text-sm text-gray-400 mb-1">
        <span id="imageRefetchProgressLabel">Processing...</span>
        <span id="imageRefetchProgressPercent">0%</span>
      </div>
      ${jobProgress('imageRefetch', 'Album images')}
    </div>
    <div id="imageRefetchResult" class="hidden mt-4 p-3 bg-gray-800/50 rounded text-sm">
      <div id="imageRefetchResultText" class="text-gray-300"></div>
    </div>
  </div>
</div>

<!-- Album Availability -->
${renderAvailabilityPanel(data.availabilityStats || {})}`;
}
export function renderReview(data) {
  const cleanupPreview = data.catalogCleanupPreview || {
    minAgeDays: 90,
    totalAlbums: 0,
    orphanAlbumsTotal: 0,
    orphanAlbums: 0,
    orphanAlbumsTooYoung: 0,
    distinctPairReferences: 0,
  };

  return `<!-- Catalog Cleanup -->
<div class="settings-group">
  <h3 class="settings-group-title">Catalog cleanup</h3>
  <div class="settings-group-content">
    <dl class="settings-metrics">
      <div><dt>Albums</dt><dd id="catalogCleanupTotalAlbums">${Number(cleanupPreview.totalAlbums || 0)}</dd></div>
      <div><dt>Unreferenced</dt><dd id="catalogCleanupOrphanTotal">${Number(cleanupPreview.orphanAlbumsTotal || 0)}</dd></div>
      <div><dt>Eligible</dt><dd id="catalogCleanupEligible">${Number(cleanupPreview.orphanAlbums || 0)}</dd></div>
      <div><dt>Too recent</dt><dd id="catalogCleanupOrphanYoungCount">${Number(cleanupPreview.orphanAlbumsTooYoung || 0)}</dd></div>
      <div><dt>Distinct pairs</dt><dd id="catalogCleanupDistinctPairCount">${Number(cleanupPreview.distinctPairReferences || 0)}</dd></div>
    </dl>
    <div class="space-y-3">
      <div>
        <label class="settings-label">Remove Orphan Albums</label>
        <p class="settings-description max-w-none">Deletes albums that are not referenced by lists, recommendations, service mappings, or artist alias source links. Click <strong>Preview</strong> to see how many will be removed.</p>
      </div>
      <div class="flex items-center gap-2 flex-wrap">
        <label for="catalogCleanupMinAgeDays" class="text-xs text-gray-400 whitespace-nowrap">Minimum age in days</label>
        <input id="catalogCleanupMinAgeDays" type="number" min="0" max="3650" value="${cleanupPreview.minAgeDays ?? 90}" class="settings-input w-24" />
        <button id="catalogCleanupPreviewBtn" class="settings-button">Preview</button>
        <button id="catalogCleanupExecuteBtn" class="settings-button settings-button-danger">Delete Safe Orphans</button>
      </div>
    </div>
    <div role="status" id="catalogCleanupStatus" class="hidden text-xs text-gray-400 mt-2"></div>
  </div>
</div>

<!-- Duplicate Album Scanner -->
<div class="settings-group">
  <h3 class="settings-group-title">Duplicate album scanner</h3>
  <div class="settings-group-content">
    <div class="space-y-3">
      <div>
        <label class="settings-label">Scan for Duplicates</label>
        <p class="settings-description">Find and review albums that may be duplicates based on fuzzy matching</p>
        <p class="text-xs text-faint mt-1">Broader matches can include more false positives. Review each match before merging.</p>
      </div>
      <div class="flex items-center gap-3 flex-wrap">
        <div class="flex items-center gap-2">
          <label for="duplicateThreshold" class="text-xs text-gray-400 whitespace-nowrap">Match breadth</label>
          <select id="duplicateThreshold" class="settings-select">
            <option value="0.03">Broad (0.03)</option>
            <option value="0.15" selected>Balanced (0.15)</option>
            <option value="0.30">Narrow (0.30)</option>
          </select>
        </div>
        <button id="scanDuplicatesBtn" class="settings-button">Scan & Review</button>
      </div>
    </div>
    <div id="duplicateScanStatus" class="hidden mt-3 text-sm text-gray-400"></div>
    <div class="space-y-3 mt-4 pt-4 border-t border-gray-700/50">
      <div>
        <label class="settings-label">Manual Album Reconciliation</label>
        <p class="settings-description">Review manually-added albums that may match existing canonical albums</p>
        <p class="text-xs text-faint mt-1">Broader matches can include more false positives. Review each match before merging.</p>
      </div>
      <div class="flex items-center gap-3 flex-wrap">
        <div class="flex items-center gap-2">
          <label for="manualAlbumThreshold" class="text-xs text-gray-400 whitespace-nowrap">Match breadth</label>
          <select id="manualAlbumThreshold" class="settings-select">
            <option value="0.03">Broad (0.03)</option>
            <option value="0.15" selected>Balanced (0.15)</option>
            <option value="0.30">Narrow (0.30)</option>
          </select>
        </div>
        <button id="auditManualAlbumsBtn" class="settings-button">Audit Manual Albums</button>
      </div>
    </div>
    <div id="manualAlbumAuditStatus" class="hidden mt-3 text-sm text-gray-400"></div>
  </div>
</div>

<!-- Historical List Import -->
<div class="settings-group">
  <h3 class="settings-group-title">Historical list import</h3>
  <div class="settings-group-content">
    <div class="settings-row">
      <div class="settings-row-label">
        <label class="settings-label">Import Historical Lists</label>
        <p class="settings-description">Preview and import list JSON files for registered users</p>
      </div>
      <div class="settings-row-control">
        <button id="historicalListImportBtn" class="settings-button">Choose Files</button>
      </div>
    </div>
  </div>
</div>`;
}
