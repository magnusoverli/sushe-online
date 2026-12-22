/**
 * The Gothic Precision app header: spaced logo over the sidebar column,
 * the year-lock indicator, and on the right the search, About and Settings
 * hexagon buttons. The spyglass opens the album search,
 * which grows leftwards (src/js/modules/header-search-toggle.js).
 */
const { mobileAlbumSearchBarTemplate } = require('./mobile-album-search-bar');
const { gothicLogo } = require('../utils/gothic-ornaments.mjs');
const { gothicIcon } = require('./gothic-icons');

// Search, About and Settings take the list head's hexagon icon button
// (Columns, ⋮): same frame, size and 16px glyph.
const HEADER_BUTTON = 'g-btn g-btn-quiet g-btn-hex';
const HEADER_GLYPH = { size: 16 };

const mobileNavButtons = (activeSection) =>
  activeSection === 'home'
    ? `
        <button type="button" data-app-action="toggle-mobile-menu" class="lg:hidden p-2 -m-2 text-gray-400 active:text-white touch-target" aria-label="Open menu">
          <i class="fas fa-bars text-lg"></i>
        </button>
        <button id="mobileAlbumSearchBtn" type="button" class="lg:hidden ${HEADER_BUTTON} touch-target" aria-label="Search albums" aria-controls="mobileAlbumSearchBar" aria-expanded="false">
          ${gothicIcon('search', HEADER_GLYPH)}
        </button>
        `
    : `
        <a href="/" class="lg:hidden p-2 -m-2 text-gray-400 active:text-white touch-target">
          <i class="fas fa-arrow-left text-lg" aria-hidden="true"></i><span class="sr-only">Back to lists</span>
        </a>
        `;

// Only the list app mounts the panels. Standalone pages link back to them.
function headerPanelControl(activeSection, name) {
  const id = name === 'About' ? 'aboutButton' : 'newSettingsButton';
  const attributes = `class="${HEADER_BUTTON} touch-target" title="${name}" aria-label="${name}" id="${id}"`;
  const panel = name.toLowerCase();
  const icon = gothicIcon(panel, HEADER_GLYPH);
  return activeSection === 'home'
    ? `<button type="button" data-app-action="open-${panel}" ${attributes}>${icon}</button>`
    : `<a href="/#${panel}" ${attributes}>${icon}</a>`;
}

const albumSearchField = () => `
        <div id="albumSearchContainer" class="g-search relative min-w-0">
          <button id="albumSearchToggle" type="button" class="g-search-toggle ${HEADER_BUTTON}" title="Search albums" aria-label="Search albums" aria-expanded="false" aria-controls="albumSearchInput">
            ${gothicIcon('search', HEADER_GLYPH)}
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
        <span id="mobileCurrentListName" class="lg:hidden absolute left-1/2 -translate-x-1/2 text-base text-gray-300 font-medium truncate max-w-[60%] hidden"></span>
        ${activeSection === 'home' ? '<span data-lock-countdown role="timer" hidden></span>' : ''}
      </div>

${activeSection === 'home' ? mobileAlbumSearchBarTemplate() : ''}

      <div class="g-header-actions mobile-header-actions flex items-center">
        ${activeSection === 'home' ? `<div class="g-header-search hidden lg:flex">${albumSearchField()}</div>` : ''}
        ${headerPanelControl(activeSection, 'About')}
        ${headerPanelControl(activeSection, 'Settings')}
      </div>
    </div>
  </header>
`;

module.exports = { gothicHeaderComponent };
