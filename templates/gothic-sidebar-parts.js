/**
 * Static parts of the Gothic Precision sidebar: the "Lists" heading with
 * the collapse button, the thorned spine in the left margin, and the
 * labelled create / collection / import buttons. IDs match the classic
 * sidebar in views/spotify-page.ejs. The list tree itself is rendered by
 * src/js/modules/list-nav.js for both interfaces and restyled in CSS.
 */
const { gothicIcon } = require('./gothic-icons');
const { gothicLogo } = require('./gothic-ornaments');

// The thorned spine runs the full height of the sidebar; its line, thorns
// and gem repeat as mask tiles (src/styles/gothic/app-shell.css).
const SPINE = `<div class="g-spine" aria-hidden="true"><span class="g-spine-line"></span><span class="g-spine-gems"></span></div>`;

const gothicSidebarHead = () => `
      ${SPINE}
      <div class="g-sidebar-head">
        <span class="g-eyebrow g-sidebar-title">Lists</span>
        <button id="sidebarToggle" type="button" class="g-sidebar-toggle" title="Toggle sidebar" aria-label="Collapse sidebar">
          ${gothicIcon('collapse', { size: 16 })}
        </button>
      </div>`;

const gothicSidebarActions = () => `
      <div class="g-sidebar-actions sidebar-actions-container shrink-0">
        <button id="createListBtn" type="button" class="g-btn g-btn-outline g-btn-hex-wide g-btn-block" title="Create List">
          ${gothicIcon('plus', { size: 14 })}<span class="g-btn-label">Create list</span>
        </button>
        <div class="g-sidebar-actions-row">
          <button id="createCollectionBtn" type="button" class="g-btn g-btn-outline g-btn-hex-wide" title="Create Collection">
            ${gothicIcon('collection', { size: 14 })}<span class="g-btn-label">Collection</span>
          </button>
          <button id="importBtn" type="button" class="g-btn g-btn-outline g-btn-hex-wide" title="Import List">
            ${gothicIcon('import', { size: 14 })}<span class="g-btn-label">Import</span>
          </button>
        </div>
      </div>`;

// Mobile lists drawer (#mobileMenuDrawer): the logo beside the close
// button, and the three actions as labelled squares. data-app-action hooks
// match the classic drawer in views/spotify-page.ejs.
const gothicDrawerHead = () => `
        <div class="g-drawer-head" style="padding-top: calc(14px + env(safe-area-inset-top, 0px))">
          ${gothicLogo({ className: 'g-drawer-logo' })}
          <button type="button" data-app-action="toggle-mobile-menu" aria-label="Close menu" class="g-icon-btn touch-target">
            ${gothicIcon('x', { size: 18 })}
          </button>
        </div>`;

const DRAWER_ACTIONS = [
  ['create-list', 'Create List', gothicIcon('plus', { size: 16 }), 'New list'],
  [
    'create-collection',
    'Create Collection',
    gothicIcon('collection', { size: 16 }),
    'Collection',
  ],
  ['import-list', 'Import List', gothicIcon('import', { size: 16 }), 'Import'],
];

const gothicDrawerActions = () => `
        <div class="g-drawer-actions" style="padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px))">
          ${DRAWER_ACTIONS.map(
            ([
              action,
              title,
              iconHtml,
              label,
            ]) => `<button type="button" data-app-action="${action}" data-close-mobile-menu class="g-drawer-action" title="${title}">
            ${iconHtml}<span>${label}</span>
          </button>`
          ).join('\n          ')}
        </div>`;

module.exports = {
  gothicSidebarHead,
  gothicSidebarActions,
  gothicDrawerHead,
  gothicDrawerActions,
};
