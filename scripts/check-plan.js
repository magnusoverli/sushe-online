const path = require('node:path');
const { integrationTests } = require('./run-tests');

// Only narrow the PR suite for explicitly covered areas. Keep shared code
// out of these rules so a new dependency cannot silently lose coverage.
const areas = [
  {
    name: 'Desktop list header',
    match:
      /^(src\/styles\/gothic\/list-rail-handoff\.css|src\/js\/modules\/album-display\/gothic-list-head\.js)$/,
    unit: ['gothic-list-head', 'gothic-chrome', 'gothic-final-polish'],
    browser: ['gothic-precision', 'ui-coherence'],
  },
  {
    name: 'Sidebar and header',
    match:
      /^src\/styles\/((app|global)\/sidebar(-prepaint)?|gothic\/header)\.css$/,
    unit: [
      'app-page-shell',
      'gothic-chrome',
      'header-search-toggle',
      'aoty-sidebar',
    ],
    browser: [
      'sidebar-density',
      'sidebar-scrolling',
      'gothic-precision',
      'ui-coherence',
    ],
  },
  {
    name: 'Aggregate list',
    match:
      /^src\/(styles\/gothic\/aoty\.css$|js\/aggregate-list\/|js\/modules\/aoty-view\.js$)/,
    unit: [
      'aggregate-list-filter',
      'aggregate-list-page',
      'aoty-actions',
      'aoty-sidebar',
    ],
    browser: ['gothic-precision', 'aoty-menu'],
  },
  {
    name: 'Album editing',
    match:
      /^src\/(styles\/(gothic\/album-field-editor|gothic\/add-album|app\/add-album-modal)\.css$|js\/modules\/(album-field-editor\/|manual-album-cover\.js$|add-album-modal(-view)?\.js$))/,
    unit: [
      'album-field-editor',
      'manual-album-cover',
      'add-album-modal-view',
      'musicbrainz-search-lifecycle',
    ],
    browser: [
      'album-field-editor',
      'album-actions',
      'add-album-modal',
      'ui-coherence',
    ],
  },
  {
    name: 'Album layout',
    match:
      /^(src\/styles\/(gothic\/(album-table|mobile)|app\/album-(grid|rows)|global\/album-(badges|list))\.css|src\/js\/modules\/album-display\/(desktop-layout|mobile-layout|cover-parts|cover-source|position-badge)\.js)$/,
    unit: [
      'album-display',
      'album-render-parts',
      'album-shared-layout',
      'gothic-mobile-card',
      'position-badge',
    ],
    browser: [
      'album-actions',
      'mobile-album-card',
      'main-list-ranks',
      'ui-coherence',
    ],
  },
  {
    name: 'Mobile navigation',
    match: /^src\/js\/modules\/(mobile-drawer|mobile-gestures)\.js$/,
    unit: [
      'app-page-shell',
      'mobile-ui',
      'mobile-routing',
      'mobile-ui-list-menus',
    ],
    browser: [
      'gothic-precision',
      'mobile-album-card',
      'ui-coherence',
      'main-list-ranks',
    ],
  },
  {
    name: 'Track picker',
    match:
      /^src\/(styles\/(app|gothic)\/track-picker\.css$|js\/modules\/track-picker\/)/,
    unit: ['track-picker', 'album-display'],
    browser: ['track-picker', 'mobile-album-card', 'ui-coherence'],
  },
  {
    name: 'Album reordering',
    match:
      /^(src\/js\/modules\/(sorting|list-reorder|drag-ghost-layer|sortable-loader)\.js|services\/list\/write\/(reorder-items|validate-order)\.js)$/,
    unit: [
      'sorting-lifecycle',
      'list-reorder',
      'drag-ghost-layer',
      'main-list-ranks',
      'list-write-queue',
    ],
    integration: ['test/integration/list-write-efficiency.test.js'],
    browser: ['main-list-ranks', 'reorder-coordination', 'locked-list'],
  },
  {
    name: 'Browser extension',
    match: /^(browser-extension\/|test\/helpers\/extension-auth-app\.js$)/,
    unit: [
      'extension-album-payload',
      'extension-auth-state',
      'extension-auth-trigger',
      'extension-context-menu',
      'extension-messaging',
      'extension-shared-utils',
      'extension-stability',
      'extension-state',
      'extension-token-hashing',
      'extension-token-routes',
      'rym-album-extractor',
      'rym-content-script',
      'rym-presence-badges',
      'sushe-tab-navigation',
      'album-add-service',
      'album-presence-service',
      'security-remediation',
    ],
    browser: ['extension-auth'],
  },
];

function createPlan(files, unitFiles, deleted = []) {
  const unit = new Set();
  const browser = new Set();
  const integration = new Set();
  const reasons = new Set();
  const fallback = deleted.filter((file) => !/\.md$/i.test(file));
  for (const file of files) {
    if (/\.md$/i.test(file)) continue;
    const direct = 'test/' + path.basename(file, '.js') + '.test.js';
    if (unitFiles.includes(direct)) unit.add(direct);
    if (unitFiles.includes(file)) {
      unit.add(file);
      continue;
    }
    if (integrationTests.includes(file)) {
      integration.add(file);
      continue;
    }
    if (/^test\/e2e\/[\w-]+\.spec\.js$/.test(file)) {
      browser.add(file);
      continue;
    }
    const area = areas.find((rule) => rule.match.test(file));
    if (!area) {
      fallback.push(file);
      continue;
    }
    reasons.add(area.name);
    for (const name of area.unit) unit.add('test/' + name + '.test.js');
    for (const name of area.browser)
      browser.add('test/e2e/' + name + '.spec.js');
    for (const suite of area.integration || []) integration.add(suite);
  }
  if (files.includes('scripts/run-tests.js'))
    unit.add('test/test-runner.test.js');
  if (fallback.length && unitFiles.includes('test/health-routes.test.js'))
    unit.add('test/health-routes.test.js');
  if (
    fallback.some((file) => /auth|security|permission|middleware/.test(file))
  ) {
    for (const file of unitFiles)
      if (/^test\/(auth-|security-|extension-token-)/.test(file))
        unit.add(file);
  }
  return {
    reasons: [...reasons],
    fallback,
    unit: [...unit],
    browser: [...browser],
    integration: [...integration],
    database: [...files, ...deleted].some((file) =>
      /^(db\/|scripts\/database\/|migrations\/)/.test(file)
    ),
  };
}

module.exports = { createPlan, areas };
