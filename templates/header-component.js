/**
 * The app header (logo, album search, about/settings buttons), shared by the
 * list app and the aggregate list page. Controls trigger page actions via
 * data-app-action (see src/js/modules/app-actions.js).
 */
const { mobileAlbumSearchBarTemplate } = require('./mobile-album-search-bar');

const CLASSIC_SEARCH_ICON = '<i class="fas fa-search text-lg"></i>';

/**
 * Mobile-only left controls: menu and search on the list page, a back link
 * elsewhere. Shared by the classic and Gothic Precision headers; the Gothic
 * header passes its own hexagon search icon.
 */
const mobileNavButtons = (activeSection, searchIcon = CLASSIC_SEARCH_ICON) =>
  activeSection === 'home'
    ? `
        <button type="button" data-app-action="toggle-mobile-menu" class="lg:hidden p-2 -m-2 text-gray-400 active:text-white touch-target" aria-label="Open menu">
          <i class="fas fa-bars text-lg"></i>
        </button>
        <button id="mobileAlbumSearchBtn" type="button" class="lg:hidden p-2 -m-2 text-gray-400 active:text-white touch-target" aria-label="Search albums" aria-controls="mobileAlbumSearchBar" aria-expanded="false">
          ${searchIcon}
        </button>
        `
    : `
        <a href="/" class="lg:hidden p-2 -m-2 text-gray-400 active:text-white touch-target">
          <i class="fas fa-arrow-left text-lg"></i>
        </a>
        `;

/** Current list name, centred in the mobile header. */
const MOBILE_LIST_NAME = `<span id="mobileCurrentListName" class="lg:hidden absolute left-1/2 -translate-x-1/2 text-base text-gray-300 font-medium truncate max-w-[60%] hidden"></span>`;

// Only the list app mounts the panels. Standalone pages link back to them.
function headerPanelControl(activeSection, name, className, icon) {
  const id = name === 'About' ? 'aboutButton' : 'newSettingsButton';
  const attributes = `class="${className}" title="${name}" aria-label="${name}" id="${id}"`;
  const panel = name.toLowerCase();
  return activeSection === 'home'
    ? `<button type="button" data-app-action="open-${panel}" ${attributes}>${icon}</button>`
    : `<a href="/#${panel}" ${attributes}>${icon}</a>`;
}

const panelClass =
  'p-2 -m-2 flex items-center justify-center text-gray-400 hover:text-white transition duration-200 touch-target';

const headerComponent = (_user, activeSection = 'home') => `
  <header class="relative z-50 chrome-bar border-b border-gray-700/50">
    <!-- Fill the parent safe-area padding without creating a fixed compositor layer. -->
    <div class="absolute bottom-full left-0 right-0 z-50 chrome-bar" style="height: env(safe-area-inset-top, 0px)"></div>
    <div class="mobile-header-row relative flex items-center justify-between h-12 lg:h-14 px-3 lg:px-0">
      <!-- Mobile menu button -->
      <div class="mobile-header-left flex items-center gap-3 pl-1 lg:w-60 lg:justify-center lg:gap-0 lg:pl-0">
${mobileNavButtons(activeSection)}
        <a href="/" class="hidden lg:inline font-serif text-xl lg:text-2xl font-semibold text-accent transition duration-200">SuShe</a>
      </div>

      <!-- Current list name (mobile only) -->
      ${MOBILE_LIST_NAME}

      <!-- Center zone (desktop only): album search + year lock indicator -->
      <div class="hidden lg:flex flex-1 items-center justify-center gap-4 px-4 min-w-0">
        ${
          activeSection === 'home'
            ? `
        <div id="albumSearchContainer" class="relative w-full max-w-md min-w-0">
          <i class="fas fa-search pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ornament text-xs"></i>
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
            class="w-full rounded-lg border border-gray-700 bg-gray-900/60 py-1.5 pl-9 pr-16 text-sm text-gray-200 placeholder-placeholder outline-none transition-colors focus:border-red-600 focus:bg-gray-900/90 focus:ring-1 focus:ring-red-600/40"
          />
          <button
            id="albumSearchClear"
            type="button"
            title="Clear search"
            aria-label="Clear search"
            class="absolute right-9 top-1/2 hidden -translate-y-1/2 p-1 text-faint transition-colors hover:text-gray-200"
          >
            <i class="fas fa-times text-xs"></i>
          </button>
          <button
            id="albumSearchOptionsBtn"
            type="button"
            title="Choose which fields to search"
            aria-label="Search options"
            aria-haspopup="true"
            aria-expanded="false"
            class="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-faint transition-colors hover:text-gray-200"
          >
            <i class="fas fa-sliders-h text-xs"></i>
          </button>
        </div>
        `
            : ''
        }
        <div id="headerLockIndicator" class="flex flex-shrink-0 items-center gap-2 text-sm text-yellow-400"></div>
      </div>

${activeSection === 'home' ? mobileAlbumSearchBarTemplate() : ''}

      <!-- User menu -->
      <div class="mobile-header-actions flex items-center pr-0.5 lg:pr-3">
        ${headerPanelControl(activeSection, 'About', panelClass, '<i class="fas fa-info-circle text-lg"></i>')}
        ${headerPanelControl(activeSection, 'Settings', `${panelClass} ml-3 lg:ml-4`, '<i class="fas fa-sliders-h text-lg lg:text-[1.375rem]"></i>')}
      </div>
    </div>
  </header>
`;

module.exports = {
  headerComponent,
  headerPanelControl,
  mobileNavButtons,
  MOBILE_LIST_NAME,
};
