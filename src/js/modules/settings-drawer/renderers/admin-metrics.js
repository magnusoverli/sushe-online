import { escapeHtml } from '../../../utils/html-utils.js';

function metrics(values) {
  return `<dl class="settings-metrics">${values
    .map(
      ([label, value]) =>
        `<div><dt>${label}</dt><dd>${escapeHtml(String(value ?? 0))}</dd></div>`
    )
    .join('')}</dl>`;
}

export function renderYearStats(stats) {
  return metrics([
    ['Contributors', stats.participantCount],
    ['Albums', stats.totalAlbums],
    ['3+ votes', stats.albumsWith3PlusVoters],
    ['2 votes', stats.albumsWith2Voters],
  ]);
}

export function renderSummaryStats(stats) {
  if (!stats)
    return '<p class="settings-description">Summary stats unavailable.</p>';
  return metrics([
    ['Total Albums', stats.totalAlbums],
    ['With summary', stats.withSummary],
    ['No summary found', stats.attemptedNoSummary],
    ['Never attempted', stats.neverAttempted],
  ]);
}

export function renderImageStats(stats) {
  if (!stats)
    return '<p class="settings-description">Image stats unavailable.</p>';
  return (
    metrics([
      ['Total Albums', stats.totalAlbums],
      ['With image', stats.withImage],
      ['Without image', stats.withoutImage],
    ]) +
    `<p class="settings-description">Average ${Number(stats.avgSizeKb || 0)} KB · Min ${Number(stats.minSizeKb || 0)} KB · Max ${Number(stats.maxSizeKb || 0)} KB</p>`
  );
}

export function renderAvailabilityStatsGrid(stats) {
  if (!stats)
    return '<p class="settings-description">Availability stats unavailable.</p>';
  return metrics([
    ['Total Albums', stats.totalAlbums],
    ['Resolved', stats.resolved],
    ['Unresolved', stats.unresolved],
  ]);
}

export function jobProgress(id, label) {
  return `<progress class="backup-transfer-progress" id="${id}ProgressBar" value="0" max="100" aria-label="${label}"></progress>`;
}
