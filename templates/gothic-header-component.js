/**
 * The Gothic Precision app header: spaced logo over the sidebar column,
 * the year-lock indicator, and on the right a search spyglass beside the
 * About / Settings hexagon buttons. The spyglass opens the album search,
 * which grows leftwards (src/js/modules/header-search-toggle.js). Element IDs and data-app-action hooks
 * match the classic header (templates/header-component.js), so the same
 * scripts drive both. The mobile row keeps the classic controls.
 */
const { mobileAlbumSearchBarTemplate } = require('./mobile-album-search-bar');
const { mobileNavButtons, MOBILE_LIST_NAME } = require('./header-component');
const { gothicLogo } = require('./gothic-ornaments');
const { gothicIcon } = require('./gothic-icons');

const albumSearchField = () => `
        <div id="albumSearchContainer" class="g-search relative min-w-0">
          <button id="albumSearchToggle" type="button" class="g-search-toggle" title="Search albums" aria-label="Search albums" aria-expanded="false" aria-controls="albumSearchInput">
            ${gothicIcon('search', { className: 'g-search-icon' })}
          </button>
          <input
            id="albumSearchInput"
            type="search"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            placeholder="Search your albums…"
            aria-label="Search albums across your lists"
            role="combobox"
            aria-expanded="false"
            aria-controls="albumSearchResults"
            aria-autocomplete="list"
            class="g-search-input"
          />
          <button id="albumSearchClear" type="button" title="Clear search" aria-label="Clear search" class="g-search-clear hidden">
            ${gothicIcon('x', { size: 14 })}
          </button>
          <button id="albumSearchOptionsBtn" type="button" title="Choose which fields to search" aria-label="Search options" aria-haspopup="true" aria-expanded="false" class="g-search-options">
            ${gothicIcon('sliders', { size: 16 })}
          </button>
        </div>`;

const gothicHeaderComponent = (_user, activeSection = 'home') => `
  <header class="g-header relative z-50 chrome-bar">
    <div class="absolute bottom-full left-0 right-0 z-50 chrome-bar" style="height: env(safe-area-inset-top, 0px)"></div>
    <div class="g-header-row mobile-header-row relative flex items-center justify-between h-12 px-3 lg:px-0">
      <div class="g-header-brand mobile-header-left flex items-center gap-3 pl-1 lg:pl-0">
${mobileNavButtons(activeSection)}
        <a href="/" class="g-header-logo hidden lg:flex" aria-label="SuShe Online home">${gothicLogo()}</a>
      </div>

      <div class="g-mobile-title lg:hidden">
        <span class="g-mobile-logo" aria-hidden="true">S·U·S·H·E</span>
        ${MOBILE_LIST_NAME}
      </div>

      <div class="g-header-center hidden lg:flex items-center min-w-0">
        <div id="headerLockIndicator" class="g-lock-indicator flex flex-shrink-0 items-center"></div>
      </div>

${activeSection === 'home' ? mobileAlbumSearchBarTemplate() : ''}

      <div class="g-header-actions mobile-header-actions flex items-center">
        ${activeSection === 'home' ? `<div class="g-header-search hidden lg:flex">${albumSearchField()}</div>` : ''}
        <button type="button" data-app-action="open-about" class="g-icon-btn touch-target" title="About" aria-label="About" id="aboutButton">
          ${gothicIcon('about')}
        </button>
        <button type="button" data-app-action="open-settings" class="g-icon-btn touch-target" title="Settings" aria-label="Settings" id="newSettingsButton">
          ${gothicIcon('settings')}
        </button>
      </div>
    </div>
  </header>
`;

module.exports = { gothicHeaderComponent };
