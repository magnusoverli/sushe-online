import { action, disclosureLabel, group, row } from './settings-elements.js';
import { renderSummaryConfig } from './summary-config-renderer.js';
import { renderAvailabilityPanel } from './availability-panel.js';
import {
  renderSummaryStats,
  renderImageStats,
  jobProgress,
} from './admin-metrics.js';

function summaryJob(stats) {
  const controls = `${action('fetchAlbumSummariesBtn', 'Fetch missing')}
    <button id="regenerateAllSummariesBtn" class="settings-button" title="Regenerate all summaries (including existing ones)">Regenerate all</button>
    <button id="stopAlbumSummariesBtn" class="settings-button settings-button-danger hidden">Stop</button>`;
  return group(
    'Album summaries',
    `
    <div id="albumSummaryStats" class="mb-4">${renderSummaryStats(stats)}</div>
    ${row('Fetch album summaries', 'Fetch missing descriptions or replace every summary. Regeneration uses additional API credits.', controls)}
    <details class="settings-disclosure" id="settings-summary-model">
      ${disclosureLabel('Summary settings')}${renderSummaryConfig()}
    </details>
    <div id="albumSummaryProgress" class="hidden mt-4">
      ${jobProgress('albumSummary', 'Album summaries')}
      <div id="albumSummaryProgressText" class="settings-description"></div>
    </div>`
  );
}

function imageJob(stats) {
  const controls = `${action('refetchAlbumImagesBtn', 'Refetch images')}
    <button id="stopRefetchImagesBtn" class="settings-button settings-button-danger hidden">Stop</button>`;
  return group(
    'Album images',
    `
    <div id="albumImageStats" class="mb-4">${renderImageStats(stats)}</div>
    ${row('Refetch album images', 'Download covers from Cover Art Archive and iTunes at 512 × 512. Skips covers already at least 512 × 512 or 100 KB.', controls)}
    <div id="imageRefetchProgress" class="hidden mt-4">
      <div class="flex justify-between settings-description mb-1">
        <span id="imageRefetchProgressLabel">Processing...</span>
        <span id="imageRefetchProgressPercent">0%</span>
      </div>
      ${jobProgress('imageRefetch', 'Album images')}
    </div>
    <div id="imageRefetchResult" class="hidden settings-description">
      <div id="imageRefetchResultText"></div>
    </div>`
  );
}

export function renderJobs(data) {
  return (
    summaryJob(data.summaryStats?.stats) +
    imageJob(data.imageStats?.stats) +
    renderAvailabilityPanel(data.availabilityStats || {})
  );
}

function cleanup(preview = {}) {
  return group(
    'Catalog cleanup',
    `
    <dl class="settings-metrics">
      <div><dt>Albums</dt><dd id="catalogCleanupTotalAlbums">${Number(preview.totalAlbums || 0)}</dd></div>
      <div><dt>Unreferenced</dt><dd id="catalogCleanupOrphanTotal">${Number(preview.orphanAlbumsTotal || 0)}</dd></div>
      <div><dt>Eligible</dt><dd id="catalogCleanupEligible">${Number(preview.orphanAlbums || 0)}</dd></div>
      <div><dt>Too recent</dt><dd id="catalogCleanupOrphanYoungCount">${Number(preview.orphanAlbumsTooYoung || 0)}</dd></div>
      <div><dt>Distinct pairs</dt><dd id="catalogCleanupDistinctPairCount">${Number(preview.distinctPairReferences || 0)}</dd></div>
    </dl>
    <h4 class="settings-label">Remove orphan albums</h4>
    <p class="settings-description">Deletes albums with no references in lists, recommendations, service mappings or artist alias source links. Preview the count before deleting.</p>
    <div class="settings-row">
      <label class="settings-filter">Minimum age in days
        <input id="catalogCleanupMinAgeDays" type="number" min="0" max="3650" value="${Number(preview.minAgeDays ?? 90)}" class="settings-input w-24">
      </label>
      <div class="settings-row-control">
        ${action('catalogCleanupPreviewBtn', 'Preview')}
        <button id="catalogCleanupExecuteBtn" class="settings-button settings-button-danger">Delete safe orphans</button>
      </div>
    </div>
    <div role="status" id="catalogCleanupStatus" class="hidden settings-description"></div>`
  );
}

function scanner(title, detail, threshold, button, status) {
  return `<div class="settings-scanner">
    <h4 class="settings-label">${title}</h4>
    <p class="settings-description">${detail}</p>
    <div class="settings-row">
      <label class="settings-filter">Match breadth
        <select id="${threshold}" class="settings-select">
          <option value="0.03">Broad (0.03)</option>
          <option value="0.15" selected>Balanced (0.15)</option>
          <option value="0.30">Narrow (0.30)</option>
        </select>
      </label>
      <div class="settings-row-control">${button}</div>
    </div>
    <div id="${status}" class="hidden settings-description" role="status"></div>
  </div>`;
}

export function renderReview(data) {
  return (
    cleanup(data.catalogCleanupPreview || {}) +
    group(
      'Duplicate album scanner',
      scanner(
        'Scan for duplicates',
        'Find similar album names. Broader matches can include more false positives. Review each match before merging.',
        'duplicateThreshold',
        action('scanDuplicatesBtn', 'Scan & review'),
        'duplicateScanStatus'
      ) +
        scanner(
          'Manual album reconciliation',
          'Compare manually added albums with existing catalog entries. Review each match before merging.',
          'manualAlbumThreshold',
          action('auditManualAlbumsBtn', 'Audit manual albums'),
          'manualAlbumAuditStatus'
        )
    ) +
    group(
      'Historical list import',
      row(
        'Import historical lists',
        'Preview and import list JSON files for registered users.',
        action('historicalListImportBtn', 'Choose files')
      )
    )
  );
}
