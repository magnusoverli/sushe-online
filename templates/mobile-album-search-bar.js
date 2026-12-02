/**
 * Mobile album-search bar markup — the real header enters search mode when it
 * opens, so this sits in normal header flow instead of overlaying the row.
 *
 * Kept in its own module so templates/auth-templates.js stays within the
 * maintainability file-size budget. The behaviour (open/close, search,
 * results, jump-to-album) lives in src/js/modules/mobile-album-search.js; the
 * appearance lives in src/styles/app/mobile-album-search.css under `.album-search-mobile-*`.
 */
const mobileAlbumSearchBarTemplate = () => `
      <!-- Mobile album search bar: shown when the header enters search mode -->
      <div id="mobileAlbumSearchBar" role="search" aria-hidden="true" inert class="album-search-mobile-bar lg:hidden flex items-center gap-2 flex-1 min-w-0">
        <button id="mobileAlbumSearchBack" type="button" aria-label="Close search" class="p-2 -m-2 text-gray-300 active:text-white touch-target">
          <i class="fas fa-arrow-left text-lg"></i>
        </button>
        <div class="album-search-mobile-input-wrap relative flex-1 min-w-0">
          <input
            id="mobileAlbumSearchInput"
            type="search"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            placeholder="Search your albums…"
            aria-label="Search albums across your lists"
            role="combobox"
            aria-expanded="false"
            aria-controls="mobileAlbumSearchResults"
            aria-autocomplete="list"
            class="album-search-mobile-input"
          />
          <button id="mobileAlbumSearchClear" type="button" aria-label="Clear search" class="absolute right-0 top-1/2 hidden -translate-y-1/2 flex items-center justify-center px-3 text-gray-500 active:text-gray-200 touch-target">
            <i class="fas fa-times"></i>
          </button>
        </div>
        <button id="mobileAlbumSearchOptionsBtn" type="button" aria-label="Choose which fields to search" aria-haspopup="dialog" class="p-2 -m-1 text-gray-300 active:text-white touch-target">
          <i class="fas fa-sliders-h text-lg"></i>
        </button>
      </div>
      `;

module.exports = { mobileAlbumSearchBarTemplate };
