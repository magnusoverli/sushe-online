/**
 * Static parts of the Gothic Precision sidebar: the collapse button, the
 * thorned spine in the left margin, and the footer actions (a labelled
 * Create list beside Collection and Import as hexagon icon buttons). IDs match the classic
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
        <button id="sidebarToggle" type="button" class="g-sidebar-toggle" title="Toggle sidebar" aria-label="Collapse sidebar">
          ${gothicIcon('collapse', { size: 16 })}
        </button>
      </div>`;

const gothicSidebarActions = () => `
      <div class="g-sidebar-actions sidebar-actions-container shrink-0">
        <button id="createListBtn" type="button" class="g-btn g-btn-outline g-btn-hex-wide g-sidebar-create" title="Create List">
          ${gothicIcon('plus', { size: 14 })}<span class="g-btn-label">Create list</span>
        </button>
        <button id="createCollectionBtn" type="button" class="g-btn g-btn-outline g-btn-hex" title="Create Collection" aria-label="Create collection">
          ${gothicIcon('collection', { size: 16 })}
        </button>
        <button id="importBtn" type="button" class="g-btn g-btn-outline g-btn-hex" title="Import List" aria-label="Import list">
          ${gothicIcon('import', { size: 16 })}
        </button>
      </div>`;

// Mobile lists drawer (#mobileMenuDrawer): the logo beside the close
// button, and the same footer as the desktop sidebar: a labelled New list
// beside Collection and Import as hexagon icon buttons. data-app-action hooks match
// the classic drawer in views/spotify-page.ejs.
const gothicDrawerHead = () => `
        <div class="g-drawer-head" style="padding-top: calc(14px + env(safe-area-inset-top, 0px))">
          ${gothicLogo({ className: 'g-drawer-logo' })}
          <button type="button" data-app-action="toggle-mobile-menu" aria-label="Close menu" class="g-icon-btn touch-target">
            ${gothicIcon('x', { size: 18 })}
          </button>
        </div>`;

// [action, title, icon, visible label or null for an icon-only hexagon]
const DRAWER_ACTIONS = [
  ['create-list', 'Create List', gothicIcon('plus', { size: 16 }), 'New list'],
  [
    'create-collection',
    'Create Collection',
    gothicIcon('collection', { size: 18 }),
    null,
  ],
  ['import-list', 'Import List', gothicIcon('import', { size: 18 }), null],
];

const drawerAction = ([action, title, iconHtml, label]) =>
  label
    ? `<button type="button" data-app-action="${action}" data-close-mobile-menu class="g-drawer-action g-btn g-btn-outline g-btn-hex-wide" title="${title}">
            ${iconHtml}<span>${label}</span>
          </button>`
    : `<button type="button" data-app-action="${action}" data-close-mobile-menu class="g-drawer-action g-btn g-btn-outline g-btn-hex" title="${title}" aria-label="${title}">
            ${iconHtml}
          </button>`;

const gothicDrawerActions = () => `
        <div class="g-drawer-actions" style="padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px))">
          ${DRAWER_ACTIONS.map(drawerAction).join('\n          ')}
        </div>`;

module.exports = {
  gothicSidebarHead,
  gothicSidebarActions,
  gothicDrawerHead,
  gothicDrawerActions,
};
