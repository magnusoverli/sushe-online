/**
 * The app header (logo, album search, about/settings buttons), shared by the
 * list app and the aggregate list page. Controls trigger page actions via
 * data-app-action (see src/js/modules/app-actions.js).
 */
const { mobileAlbumSearchBarTemplate } = require('./mobile-album-search-bar');

const headerComponent = (_user, activeSection = 'home') => `
  <header class="relative z-50 border-b border-gray-700/50" style="background: linear-gradient(to top, rgba(43,49,71,0.5) 0%, rgba(9,13,23,0.5) 100%), linear-gradient(90deg, #2b3147 20%, #090d17 100%)">
    <!-- Fill the parent safe-area padding without creating a fixed compositor layer. -->
    <div class="absolute bottom-full left-0 right-0 z-50" style="height: env(safe-area-inset-top, 0px); background: linear-gradient(90deg, #2b3147 20%, #090d17 100%)"></div>
    <div class="mobile-header-row relative flex items-center justify-between h-12 lg:h-14 px-3 lg:px-0">
      <!-- Mobile menu button -->
      <div class="mobile-header-left flex items-center gap-3 pl-1 lg:w-60 lg:justify-center lg:gap-0 lg:pl-0">
        ${
          activeSection === 'home'
            ? `
        <button type="button" data-app-action="toggle-mobile-menu" class="lg:hidden p-2 -m-2 text-gray-400 active:text-white touch-target" aria-label="Open menu">
          <i class="fas fa-bars text-lg"></i>
        </button>
        <button id="mobileAlbumSearchBtn" type="button" class="lg:hidden p-2 -m-2 text-gray-400 active:text-white touch-target" aria-label="Search albums" aria-controls="mobileAlbumSearchBar" aria-expanded="false">
          <i class="fas fa-search text-lg"></i>
        </button>
        `
            : `
        <a href="/" class="lg:hidden p-2 -m-2 text-gray-400 active:text-white touch-target">
          <i class="fas fa-arrow-left text-lg"></i>
        </a>
        `
        }
        <a href="/" class="hidden lg:inline text-xl lg:text-2xl font-bold text-red-600 hover:text-red-500 transition duration-200">SuShe</a>
      </div>

      <!-- Current list name (mobile only) -->
      <span id="mobileCurrentListName" class="lg:hidden absolute left-1/2 -translate-x-1/2 text-base text-gray-300 font-medium truncate max-w-[60%] hidden"></span>

      <!-- Center zone (desktop only): album search + year lock indicator -->
      <div class="hidden lg:flex flex-1 items-center justify-center gap-4 px-4 min-w-0">
        ${
          activeSection === 'home'
            ? `
        <div id="albumSearchContainer" class="relative w-full max-w-md min-w-0">
          <i class="fas fa-search pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-xs"></i>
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
            class="w-full rounded-lg border border-gray-700 bg-gray-900/60 py-1.5 pl-9 pr-16 text-sm text-gray-200 placeholder-gray-500 outline-none transition-colors focus:border-red-600 focus:bg-gray-900/90 focus:ring-1 focus:ring-red-600/40"
          />
          <button
            id="albumSearchClear"
            type="button"
            title="Clear search"
            aria-label="Clear search"
            class="absolute right-9 top-1/2 hidden -translate-y-1/2 p-1 text-gray-500 transition-colors hover:text-gray-200"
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
            class="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-500 transition-colors hover:text-gray-200"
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
        <button type="button" data-app-action="open-about" class="p-2 -m-2 flex items-center justify-center text-gray-400 hover:text-white transition duration-200 touch-target" title="About" id="aboutButton">
          <i class="fas fa-info-circle text-lg"></i>
        </button>
        <button type="button" data-app-action="open-settings" class="p-2 -m-2 flex items-center justify-center text-gray-400 hover:text-white transition duration-200 touch-target ml-3 lg:ml-4" title="Settings" id="newSettingsButton">
          <i class="fas fa-sliders-h text-lg"></i>
        </button>
      </div>
    </div>
  </header>
`;

module.exports = { headerComponent };
