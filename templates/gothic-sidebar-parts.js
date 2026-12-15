/**
 * Static parts of the Gothic Precision sidebar: the "Lists" heading with
 * the collapse button, the thorned spine in the left margin, and the
 * labelled create / collection / import buttons. IDs match the classic
 * sidebar in views/spotify-page.ejs. The list tree itself is rendered by
 * src/js/modules/list-nav.js for both interfaces and restyled in CSS.
 */
const { gothicIcon } = require('./gothic-icons');
const { gothicLogo } = require('./gothic-ornaments');

const SPINE = `<svg class="g-spine" aria-hidden="true" focusable="false" width="14" height="380" viewBox="0 0 14 380">
        <path class="g-spine-line" d="M7 0V380M7 30L1 22M7 44L13 36M7 330L1 322M7 346L13 338"/>
        <path class="g-spine-gem" d="M7 120L11 134L7 148L3 134Z"/>
      </svg>`;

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
        <button id="createListBtn" type="button" class="g-btn g-btn-outline g-btn-block" title="Create List">
          ${gothicIcon('plus', { size: 14 })}<span class="g-btn-label">Create list</span>
        </button>
        <div class="g-sidebar-actions-row">
          <button id="createCollectionBtn" type="button" class="g-btn g-btn-quiet" title="Create Collection">
            ${gothicIcon('collection', { size: 14 })}<span class="g-btn-label">Collection</span>
          </button>
          <button id="importBtn" type="button" class="g-btn g-btn-quiet" title="Import List">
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
