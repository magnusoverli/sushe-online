import { group } from './settings-elements.js';
import { escapeHtml } from '../../../utils/html-utils.js';

export function metrics(values) {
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
    ['Total albums', stats.totalAlbums],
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
      ['Total albums', stats.totalAlbums],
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
    ['Total albums', stats.totalAlbums],
    ['Resolved', stats.resolved],
    ['Unresolved', stats.unresolved],
  ]);
}

export function jobProgress(id, label) {
  return `<progress class="transfer-progress" id="${id}ProgressBar" value="0" max="100" aria-label="${label}"></progress>`;
}

export function renderAuditResults(year, { summary, duplicates }, diagnostic) {
  const overlap = diagnostic?.overlapStats?.distribution;
  const variants = Number(diagnostic?.missedByBasic?.length || 0);
  const count = Number(duplicates?.length || 0);
  const findings = count
    ? `${count === 1 ? 'One album has' : `${count} albums have`} different IDs across sources. Matching already groups these entries. You can normalize the IDs if needed.`
    : `No data integrity issues found for ${Number(year)}.`;
  return (
    group(
      'Summary',
      metrics([
        ['List entries', summary.totalAlbumsScanned],
        ['Unique albums', summary.uniqueAlbums],
        ['Multiple IDs', summary.albumsWithMultipleIds],
        ['Changes needed', summary.totalChangesNeeded],
      ])
    ) +
    (overlap
      ? group(
          'Overlap statistics',
          metrics([
            ['On 1 list only', overlap.appearsOn1List],
            ['On 2+ lists', overlap.appearsOn2PlusLists],
            ['On 3+ lists', overlap.appearsOn3PlusLists],
            ['On 5+ lists', overlap.appearsOn5PlusLists],
          ])
        )
      : '') +
    group(
      'Findings',
      `<p class="settings-label">${findings}</p>` +
        (variants
          ? `<p class="settings-description">Automatically matched ${variants === 1 ? 'one album' : `${variants} albums`} with variant names, including special editions and remasters.</p>`
          : '')
    )
  );
}
