/* eslint-disable max-lines-per-function */

function createSpotifyComponents(deps) {
  const { modalShell, menuItem } = deps;

  // Component: Import Conflict Modal
  const importConflictModalComponent = () => `
  <div id="importConflictModal" class="hidden fixed inset-0 modal-overlay z-50 flex items-center justify-center p-4 safe-area-modal">
    <div class="bg-gray-900 border border-gray-800 rounded-lg shadow-2xl w-full max-w-md">
      <!-- Modal Header -->
      <div class="p-6 border-b border-gray-800">
        <h3 class="display-title text-2xl">List already exists</h3>
        <p class="text-sm text-gray-400 mt-1">A list named "<span id="conflictListName" class="text-gray-300"></span>" already exists.</p>
      </div>
      
      <!-- Modal Content -->
      <div class="p-6 space-y-4">
        <p class="text-gray-300 text-sm mb-4">What would you like to do?</p>
        
        <div class="space-y-3">
          <button 
            id="importOverwriteBtn"
            class="w-full text-left p-4 bg-gray-800 hover:bg-gray-700 rounded-sm border border-gray-700 hover:border-red-600 transition-colors group"
          >
            <div class="font-semibold text-white group-hover:text-red-500">Overwrite Existing List</div>
            <div class="text-xs text-gray-400 mt-1">Replace the current list with the imported one</div>
          </button>
          
          <button 
            id="importRenameBtn"
            class="w-full text-left p-4 bg-gray-800 hover:bg-gray-700 rounded-sm border border-gray-700 hover:border-red-600 transition-colors group"
          >
            <div class="font-semibold text-white group-hover:text-red-500">Rename Import</div>
            <div class="text-xs text-gray-400 mt-1">Save with a different name</div>
          </button>
          
          <button 
            id="importMergeBtn"
            class="w-full text-left p-4 bg-gray-800 hover:bg-gray-700 rounded-sm border border-gray-700 hover:border-red-600 transition-colors group"
          >
            <div class="font-semibold text-white group-hover:text-red-500">Merge Lists</div>
            <div class="text-xs text-gray-400 mt-1">Add imported albums to the existing list</div>
          </button>
        </div>
      </div>
      
      <!-- Modal Footer -->
      <div class="p-6 border-t border-gray-800">
        <button 
          id="importCancelBtn" 
          class="w-full px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-sm transition duration-200"
        >
          Cancel Import
        </button>
      </div>
    </div>
  </div>
  
  ${modalShell({
    id: 'importRenameModal',
    title: 'Choose New Name',
    subtitle:
      'Original name: <span id="originalImportName" class="text-gray-300"></span>',
    body: `
        <label class="form-label" for="importNewName">New List Name</label>
        <input type="text" id="importNewName" placeholder="Enter new name..." class="form-input-modal" maxlength="50">
        <p class="text-xs text-faint mt-2">Choose a unique name for the imported list</p>
    `,
    footer: `
        <button id="cancelImportRenameBtn" class="btn-modal-cancel">Cancel</button>
        <button id="confirmImportRenameBtn" class="btn-primary">Import with New Name</button>
    `,
  })}
`;

  // Component: Context Menus
  const contextMenusComponent = () => `
  <!-- Context Menu for Lists -->
  <div id="contextMenu" class="hidden fixed bg-gray-800 border border-gray-700 rounded-md shadow-lg py-1 z-50">
    ${menuItem({ id: 'downloadListOption', icon: 'fa-download', label: 'Download List...', hasSubmenu: true })}
    ${menuItem({ id: 'renameListOption', icon: 'fa-edit', label: 'Edit Details' })}
    ${menuItem({ id: 'toggleMainOption', icon: 'fa-star', label: '<span id="toggleMainText">Set as Main</span>' })}
    ${menuItem({ id: 'updatePlaylistOption', icon: 'fa-paper-plane', label: '<span id="updatePlaylistText">Send to Music Service</span>' })}
    ${menuItem({ id: 'listeningRoomShareOption', icon: 'fa-link', label: 'Share to Doom Room' })}
    ${menuItem({ id: 'moveListOption', icon: 'fa-folder-open', label: 'Move to Collection', hasSubmenu: true })}
    ${menuItem({ id: 'deleteListOption', icon: 'fa-trash', label: 'Delete List', hoverColor: 'hover:text-danger' })}
  </div>
  
  <!-- Context Menu for Albums -->
  <div id="albumContextMenu" class="hidden fixed bg-gray-800 border border-gray-700 rounded-md shadow-lg py-1 z-50">
    <!-- Shown when the menu acts on several selected albums -->
    <div id="albumContextMenuHeader" class="hidden px-4 pt-1 pb-2 mb-1 text-xs font-medium text-faint border-b border-gray-700 whitespace-nowrap select-none"></div>
    ${menuItem({ id: 'editAlbumOption', action: 'edit', icon: 'fa-edit', label: 'Edit Details' })}
    ${menuItem({ id: 'playAlbumOption', icon: 'fa-play', label: 'Play Album', hasSubmenu: true })}
    ${menuItem({ id: 'moveAlbumOption', icon: 'fa-arrow-right', label: 'Move to List', hasSubmenu: true })}
    ${menuItem({ id: 'copyAlbumOption', icon: 'fa-copy', label: 'Copy to List', hasSubmenu: true })}
    ${menuItem({ id: 'disqualifyAlbumOption', action: 'disqualification', icon: 'fa-ban', label: '<span id="disqualifyAlbumText">Disqualify from ranking</span>', hoverColor: 'hover:text-danger', hidden: true, iconColor: 'text-danger' })}
    ${menuItem({ id: 'recommendAlbumOption', action: 'recommend', icon: 'fa-thumbs-up', label: 'Recommend', hoverColor: 'hover:text-blue-400', hidden: true, iconColor: 'text-blue-400' })}
    <!-- Admin-only option to re-identify album from MusicBrainz -->
    <div id="adminMenuDivider" class="hidden context-menu-divider"></div>
    ${menuItem({ id: 'reidentifyAlbumOption', action: 'reidentify', icon: 'fa-sync-alt', label: 'Re-identify Album', hoverColor: 'hover:text-yellow-400', hidden: true, iconColor: 'text-yellow-400' })}
    ${menuItem({ id: 'regenerateSummaryOption', action: 'regenerate-summary', icon: 'fa-wand-magic-sparkles', label: 'Regenerate Summary', hoverColor: 'hover:text-yellow-400', hidden: true, iconColor: 'text-yellow-400' })}
    <div class="context-menu-divider"></div>
    ${menuItem({ id: 'removeAlbumOption', action: 'remove', icon: 'fa-times', label: 'Remove from List', hoverColor: 'hover:text-danger' })}
  </div>
  
  <!-- Submenu for Move to List - Years -->
  <div id="albumMoveSubmenu" class="hidden fixed bg-gray-800 border border-gray-700 rounded-md shadow-lg py-1 z-50 max-h-64 overflow-y-auto min-w-36">
    <!-- Populated dynamically with years -->
  </div>
  
  <!-- Submenu for Move to List - Lists within a year -->
  <div id="albumMoveListsSubmenu" class="hidden fixed bg-gray-800 border border-gray-700 rounded-md shadow-lg py-1 z-50 max-h-64 overflow-y-auto min-w-36">
    <!-- Populated dynamically with lists for selected year -->
  </div>
  
  <!-- Submenu for Copy to List - Years -->
  <div id="albumCopySubmenu" class="hidden fixed bg-gray-800 border border-gray-700 rounded-md shadow-lg py-1 z-50 max-h-64 overflow-y-auto min-w-36">
    <!-- Populated dynamically with years -->
  </div>

  <!-- Submenu for Copy to List - Lists within a year -->
  <div id="albumCopyListsSubmenu" class="hidden fixed bg-gray-800 border border-gray-700 rounded-md shadow-lg py-1 z-50 max-h-64 overflow-y-auto min-w-36">
    <!-- Populated dynamically with lists for selected year -->
  </div>
  
  <!-- Submenu for Play Album (Spotify Connect devices) -->
  <div id="playAlbumSubmenu" class="hidden fixed bg-gray-800 border border-gray-700 rounded-md shadow-lg py-1 z-50 max-h-64 overflow-y-auto min-w-44">
    <!-- Populated dynamically with devices -->
  </div>
  
  <!-- Submenu for Download List -->
  <div id="downloadListSubmenu" class="hidden fixed bg-gray-800 border border-gray-700 rounded-md shadow-lg py-1 z-50 min-w-44">
    <!-- Populated dynamically -->
  </div>
  
  <!-- Submenu for Move List to Collection -->
  <div id="moveListSubmenu" class="hidden fixed bg-gray-800 border border-gray-700 rounded-md shadow-lg py-1 z-50 max-h-64 overflow-y-auto min-w-44">
    <!-- Populated dynamically with collections -->
  </div>
  
  <!-- Context Menu for Recommendation Albums -->
  <div id="recommendationContextMenu" class="hidden fixed bg-gray-800 border border-gray-700 rounded-md shadow-lg py-1 z-50">
    <button id="playRecommendationOption" class="w-full flex items-center justify-between px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-white transition-colors whitespace-nowrap relative">
      <span><i class="fas fa-play mr-2 w-4 text-center"></i>Play Album</span>
      <i class="fas fa-chevron-right text-xs text-ornament ml-4"></i>
    </button>
    <button id="addToListOption" class="w-full flex items-center justify-between px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-white transition-colors whitespace-nowrap relative">
      <span><i class="fas fa-plus mr-2 w-4 text-center"></i>Add to List...</span>
      <i class="fas fa-chevron-right text-xs text-ornament ml-4"></i>
    </button>
    <div class="recommendation-owner-divider hidden context-menu-divider"></div>
    <button id="editReasoningOption" class="hidden w-full block text-left px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-white transition-colors whitespace-nowrap">
      <i class="fas fa-edit mr-2 w-4 text-center"></i>Edit Reasoning
    </button>
    <div class="recommendation-admin-divider hidden context-menu-divider"></div>
    <button id="removeRecommendationOption" class="hidden w-full block text-left px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-danger transition-colors whitespace-nowrap">
      <i class="fas fa-times mr-2 w-4 text-center"></i>Remove from Recommendations
    </button>
  </div>
  
  <!-- Submenu for Add to List - Years -->
  <div id="recommendationAddSubmenu" class="hidden fixed bg-gray-800 border border-gray-700 rounded-md shadow-lg py-1 z-50 max-h-64 overflow-y-auto min-w-36">
    <!-- Populated dynamically with years -->
  </div>
  
  <!-- Submenu for Add to List - Lists within a year -->
  <div id="recommendationAddListsSubmenu" class="hidden fixed bg-gray-800 border border-gray-700 rounded-md shadow-lg py-1 z-50 max-h-64 overflow-y-auto min-w-36">
    <!-- Populated dynamically with lists for selected year -->
  </div>
  
  <!-- Context Menu for Categories (Groups) -->
  <div id="categoryContextMenu" class="hidden fixed bg-gray-800 border border-gray-700 rounded-md shadow-lg py-1 z-50">
    <button id="renameCategoryOption" class="w-full block text-left px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-white transition-colors whitespace-nowrap">
      <i class="fas fa-edit mr-2 w-4 text-center"></i>Rename
    </button>
    <button id="deleteCategoryOption" class="w-full block text-left px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-danger transition-colors whitespace-nowrap">
      <i class="fas fa-trash mr-2 w-4 text-center"></i>Delete
    </button>
  </div>
`;

  // Component: Create List Modal
  const createListModalComponent = () => `
  <div id="createListModal" class="hidden fixed inset-0 modal-overlay z-50 flex items-center justify-center p-4 safe-area-modal">
    <div class="bg-gray-900 border border-gray-800 rounded-lg shadow-2xl w-full max-w-md">
      <!-- Modal Header -->
      <div class="p-6 border-b border-gray-800">
        <h3 class="display-title text-2xl">Create new list</h3>
      </div>
      
      <!-- Modal Content -->
      <div class="p-6 space-y-4">
        <div>
          <label class="form-label" for="newListName">
            List Name <span class="text-danger">*</span>
          </label>
          <input 
            type="text" 
            id="newListName" 
            placeholder="Enter list name..." 
            class="form-input-modal"
            maxlength="50"
          >
          <p class="text-xs text-faint mt-2">Give your list a unique name</p>
        </div>
        
        <div>
          <label class="form-label" for="newListCategory">
            Category <span class="text-danger">*</span>
          </label>
          <select 
            id="newListCategory" 
            class="form-input-modal cursor-pointer"
          >
            <option value="" disabled selected>Select a category...</option>
            <!-- Options populated dynamically by JavaScript -->
          </select>
          <p class="text-xs text-faint mt-2">Choose a year or collection for this list</p>
        </div>
        
        <!-- Dynamic input for new year (hidden by default) -->
        <div id="newYearInputContainer" class="hidden">
          <label class="form-label" for="newYearInput">
            New Year
          </label>
          <input 
            type="number" 
            id="newYearInput" 
            placeholder="e.g. 2025" 
            class="form-input-modal"
            min="1000"
            max="9999"
          >
        </div>
        
        <!-- Dynamic input for new collection (hidden by default) -->
        <div id="newCollectionInputContainer" class="hidden">
          <label class="form-label" for="newCollectionInput">
            Collection Name
          </label>
          <input 
            type="text" 
            id="newCollectionInput" 
            placeholder="e.g. Favorites, To Review..." 
            class="form-input-modal"
            maxlength="50"
          >
        </div>
        
        <p id="createCategoryError" class="text-xs text-danger hidden"></p>
      </div>
      
      <!-- Modal Footer -->
      <div class="p-6 border-t border-gray-800 flex gap-3 justify-end">
        <button 
          id="cancelCreateBtn" 
          class="btn-modal-cancel"
        >
          Cancel
        </button>
        <button 
          id="confirmCreateBtn" 
          class="btn-primary"
        >
          Create list
        </button>
      </div>
    </div>
  </div>
`;

  // Component: Create Collection Modal
  const createCollectionModalComponent = () => `
  <div id="createCollectionModal" class="hidden fixed inset-0 modal-overlay z-50 flex items-center justify-center p-4 safe-area-modal">
    <div class="bg-gray-900 border border-gray-800 rounded-lg shadow-2xl w-full max-w-md">
      <!-- Modal Header -->
      <div class="p-6 border-b border-gray-800">
        <h3 class="display-title text-2xl">Create collection</h3>
        <p class="text-sm text-gray-400 mt-1">Collections let you organize lists without a year</p>
      </div>
      
      <!-- Modal Content -->
      <div class="p-6 space-y-4">
        <div>
          <label class="form-label" for="newCollectionName">
            Collection Name <span class="text-danger">*</span>
          </label>
          <input 
            type="text" 
            id="newCollectionName" 
            placeholder="e.g. Favorites, To Review, Throwbacks..." 
            class="form-input-modal"
            maxlength="50"
          >
          <p class="text-xs text-faint mt-2">Give your collection a unique name (cannot be a year)</p>
          <p id="createCollectionError" class="text-xs text-danger mt-1 hidden"></p>
        </div>
      </div>
      
      <!-- Modal Footer -->
      <div class="p-6 border-t border-gray-800 flex gap-3 justify-end">
        <button 
          id="cancelCreateCollectionBtn" 
          class="btn-modal-cancel"
        >
          Cancel
        </button>
        <button 
          id="confirmCreateCollectionBtn" 
          class="btn-primary"
        >
          Create collection
        </button>
      </div>
    </div>
  </div>
`;

  // Component: Edit List Details Modal (formerly Rename List Modal)
  const renameListModalComponent = () => `
  <div id="renameListModal" class="hidden fixed inset-0 modal-overlay z-50 flex items-center justify-center p-4 safe-area-modal">
    <div class="bg-gray-900 border border-gray-800 rounded-lg shadow-2xl w-full max-w-md">
      <!-- Modal Header -->
      <div class="p-6 border-b border-gray-800">
        <h3 class="display-title text-2xl">Edit list details</h3>
        <p class="text-sm text-gray-400 mt-1">Editing: <span id="currentListName" class="text-gray-300"></span></p>
      </div>
      
      <!-- Modal Content -->
      <div class="p-6 space-y-4">
        <div>
          <label class="form-label" for="newListNameInput">
            List Name
          </label>
          <input 
            type="text" 
            id="newListNameInput" 
            placeholder="Enter new name..." 
            class="form-input-modal"
            maxlength="50"
          >
          <p class="text-xs text-faint mt-2">Enter a new unique name for this list</p>
        </div>
        
        <div>
          <label class="form-label" for="editListYear">
            Year
          </label>
          <input 
            type="number" 
            id="editListYear" 
            placeholder="e.g. 2025 (optional)" 
            class="form-input-modal"
            min="1000"
            max="9999"
          >
          <p class="text-xs text-faint mt-2">Year this list represents (leave empty to remove)</p>
          <p id="editYearError" class="text-xs text-danger mt-1 hidden"></p>
        </div>
      </div>
      
      <!-- Modal Footer -->
      <div class="p-6 border-t border-gray-800 flex gap-3 justify-end">
        <button 
          id="cancelRenameBtn" 
          class="btn-modal-cancel"
        >
          Cancel
        </button>
        <button 
          id="confirmRenameBtn" 
          class="btn-primary"
        >
          Save changes
        </button>
      </div>
    </div>
  </div>
`;

  // Component: Add Album Modal. One layout for every viewport: a full-screen
  // sheet on phones, a fixed-height dialog from lg up. Header, search, a
  // trail band (where you are, back, type filter), results, and a footer
  // that always offers manual entry. Styles: app/add-album-modal.css.
  const addAlbumModalComponent = () => `
  <div id="addAlbumModal" class="hidden fixed inset-0 modal-overlay z-50 flex items-center justify-center lg:p-4">
    <div class="add-album-dialog" data-view="search">
      <div class="add-album-header">
        <button type="button" id="addAlbumHeaderBack" class="add-album-icon-btn add-album-header-back" aria-label="Close Add Album">
          <i class="fas fa-arrow-left" aria-hidden="true"></i>
        </button>
        <div class="add-album-heading">
          <p class="add-album-eyebrow" id="addAlbumTargetLine">Add to <span id="addAlbumTarget" class="add-album-target"></span></p>
          <h3 class="display-title add-album-title">Add album</h3>
        </div>
        <button type="button" id="closeModalBtn" class="add-album-icon-btn add-album-close" aria-label="Close Add Album">
          <i class="fas fa-times" aria-hidden="true"></i>
        </button>
      </div>

      <div id="searchSection" class="add-album-search">
        <div class="add-album-tabs" role="group" aria-label="Search by">
          <button type="button" class="search-mode-btn add-album-tab active" data-mode="artist" aria-pressed="true">By artist</button>
          <button type="button" class="search-mode-btn add-album-tab" data-mode="album" aria-pressed="false">By album title</button>
        </div>
        <div class="add-album-field">
          <i class="fas fa-search add-album-field-icon" aria-hidden="true"></i>
          <input
            type="search"
            id="artistSearchInput"
            class="add-album-input"
            placeholder="Search for an artist…"
            aria-label="Search"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            enterkeyhint="search"
          >
          <button type="button" id="searchArtistBtn" class="add-album-search-btn" aria-label="Search">
            <span class="add-album-kbd" aria-hidden="true">↵</span><span>Search</span>
          </button>
        </div>
      </div>

      <div id="addAlbumTrail" class="add-album-trail hidden">
        <div class="add-album-crumbs">
          <button type="button" id="backToArtists" class="add-album-crumb-back hidden">
            <i class="fas fa-arrow-left" aria-hidden="true"></i><span>Artists</span>
          </button>
          <button type="button" id="backToSearch" class="add-album-crumb-back hidden">
            <i class="fas fa-arrow-left" aria-hidden="true"></i><span>Search</span>
          </button>
          <span id="addAlbumTrailSep" class="add-album-crumb-sep hidden" aria-hidden="true">/</span>
          <span id="addAlbumTrailLabel" class="add-album-crumb-current" aria-live="polite"></span>
        </div>
        <div id="addAlbumTypeFilter" class="add-album-filter hidden" role="group" aria-label="Release type"></div>
      </div>

      <div class="add-album-body">
        <div id="artistResults" class="hidden">
          <div id="artistList" class="add-album-list"></div>
        </div>

        <div id="albumResults" class="hidden">
          <div id="albumList" class="add-album-list" data-filter="all"></div>
        </div>

        <div id="manualEntryForm" class="hidden">
          <form id="manualAlbumForm" class="add-album-manual">
            <div class="add-album-manual-cover">
              <span class="add-album-label">Cover art</span>
              <label for="manualCoverArt" id="coverPreview" class="add-album-dropzone"></label>
              <input type="file" id="manualCoverArt" name="cover_art" accept="image/*" class="sr-only">
              <span class="add-album-hint">JPG or PNG, max 5 MB</span>
            </div>
            <div class="add-album-manual-fields">
              <label class="add-album-span-2">
                <span class="add-album-label">Artist <span class="text-danger">*</span></span>
                <input type="text" id="manualArtist" name="artist" class="add-album-text" placeholder="Enter artist name" required>
              </label>
              <label class="add-album-span-2">
                <span class="add-album-label">Album title <span class="text-danger">*</span></span>
                <input type="text" id="manualAlbum" name="album" class="add-album-text" placeholder="Enter album title" required>
              </label>
              <label>
                <span class="add-album-label">Release date <span class="text-danger">*</span></span>
                <input type="date" id="manualReleaseDate" name="release_date" class="add-album-text add-album-date" required max="9999-12-31">
              </label>
              <label>
                <span class="add-album-label">Country</span>
                <select id="manualCountry" name="country" class="add-album-text">
                  <option value="">Select a country…</option>
                </select>
              </label>
              <p class="add-album-hint add-album-span-2">Genres, tracks and comments can be filled in from the list afterwards.</p>
            </div>
          </form>
        </div>

        <div id="searchLoading" class="hidden" aria-busy="true" aria-label="Searching">
          <div class="add-album-skeleton"></div>
          <div class="add-album-skeleton"></div>
          <div class="add-album-skeleton"></div>
          <div class="add-album-skeleton"></div>
        </div>

        <div id="searchEmpty" class="add-album-empty">
          <p>Search by artist to browse a discography, or by album title to find a release directly.</p>
        </div>
      </div>

      <div class="add-album-footer">
        <div id="addAlbumSearchFooter" class="add-album-footer-row">
          <p class="add-album-footer-text">Can't find it? <button type="button" id="manualEntryBtn" class="add-album-link">Add album manually <span aria-hidden="true">→</span></button></p>
          <span class="add-album-kbd-hint" aria-hidden="true">Esc to close</span>
        </div>
        <div id="addAlbumManualFooter" class="add-album-footer-row add-album-footer-actions hidden">
          <span class="add-album-kbd-hint" aria-hidden="true">* required</span>
          <div class="add-album-footer-buttons">
            <button type="button" id="cancelManualEntry" class="btn-modal-cancel add-album-footer-btn">Cancel</button>
            <button type="submit" form="manualAlbumForm" class="btn-primary add-album-footer-btn">Add album</button>
          </div>
        </div>
      </div>
    </div>
  </div>
`;

  // Component: Confirmation Modal
  const confirmationModalComponent = () =>
    modalShell({
      id: 'confirmationModal',
      title: '<span id="confirmationTitle">Confirm Action</span>',
      extraContainerClass: 'transform transition-all',
      body: `
        <p id="confirmationMessage" class="text-gray-300"></p>
        <p id="confirmationSubMessage" class="text-sm text-faint mt-2"></p>
        <div id="confirmationCheckboxContainer" class="hidden mt-4">
          <label class="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" id="confirmationCheckbox" class="app-checkbox mt-1" />
            <span id="confirmationCheckboxLabel" class="text-sm text-gray-400 select-none"></span>
          </label>
        </div>
    `,
      footer: `
        <button id="confirmationCancelBtn" class="btn-modal-cancel">Cancel</button>
        <button id="confirmationConfirmBtn" class="btn-danger">Remove</button>
    `,
    });

  // Component: Recommendation Reasoning Modal
  const recommendReasoningModalComponent = () =>
    modalShell({
      id: 'recommendReasoningModal',
      title: 'Why do you recommend this album?',
      extraContainerClass: 'transform transition-all',
      body: `
        <div class="flex items-center gap-4 mb-4 p-3 bg-gray-800 rounded-lg">
          <div id="reasoningAlbumCover" class="w-12 h-12 bg-gray-700 rounded-sm flex items-center justify-center">
            <i class="fas fa-compact-disc text-ornament"></i>
          </div>
          <div class="flex-1 min-w-0">
            <p id="reasoningAlbumTitle" class="text-white font-medium truncate"></p>
            <p id="reasoningArtistName" class="text-gray-400 text-sm truncate"></p>
          </div>
        </div>
        <div>
          <label class="block text-gray-400 text-sm font-medium mb-2" for="reasoningText">
            Your reasoning <span class="text-danger">*</span>
          </label>
          <textarea id="reasoningText" rows="4" maxlength="300"
            class="form-input-modal rounded-lg resize-none"
            placeholder="Tell others why they should listen to this album..."
          ></textarea>
          <div class="flex justify-between mt-2">
            <p id="reasoningError" class="text-danger text-sm hidden">Reasoning is required</p>
            <p class="text-faint text-xs ml-auto"><span id="reasoningCharCount">0</span> / 300</p>
          </div>
        </div>
    `,
      footer: `
        <button id="reasoningCancelBtn" class="btn-modal-cancel">Cancel</button>
        <button id="reasoningSubmitBtn" class="btn-primary">Recommend</button>
    `,
    });

  const disqualificationReasonModalComponent = () =>
    modalShell({
      id: 'disqualificationReasonModal',
      title: 'Disqualify from ranking',
      body: `
        <p id="disqualificationAlbumName" class="text-sm text-gray-300 mb-4"></p>
        <label class="block text-gray-400 text-sm font-medium mb-2" for="disqualificationReason">
          Reason <span class="text-faint font-normal">(optional)</span>
        </label>
        <textarea id="disqualificationReason" rows="3" maxlength="1000"
          class="form-input-modal rounded-lg resize-none"
          placeholder="Why should this item be excluded?"></textarea>
        <p class="text-faint text-xs mt-2">The reason will be visible with the list item.</p>
      `,
      footer: `
        <button id="disqualificationReasonCancelBtn" class="btn-modal-cancel">Cancel</button>
        <button id="disqualificationReasonSubmitBtn" class="btn-danger">Disqualify</button>
      `,
    });

  // Component: View Reasoning Modal (read-only, small)
  const viewReasoningModalComponent = () => `
  <div id="viewReasoningModal" class="hidden fixed inset-0 modal-overlay z-50 flex items-center justify-center p-4 safe-area-modal">
    <div class="bg-gray-900 border border-gray-800 rounded-lg shadow-2xl w-full max-w-sm transform transition-all">
      <!-- Modal Header -->
      <div class="p-4 border-b border-gray-800 flex items-center gap-3">
        <div id="viewReasoningAlbumCover" class="w-10 h-10 bg-gray-700 rounded-sm flex items-center justify-center overflow-hidden flex-shrink-0">
          <i class="fas fa-compact-disc text-ornament"></i>
        </div>
        <div class="flex-1 min-w-0">
          <p id="viewReasoningAlbumTitle" class="text-white font-medium truncate text-sm"></p>
          <p id="viewReasoningArtistName" class="text-gray-400 text-xs truncate"></p>
        </div>
        <button id="viewReasoningCloseBtn" aria-label="Close recommendation reason" class="text-gray-400 hover:text-white p-1">
          <i class="fas fa-times" aria-hidden="true"></i>
        </button>
      </div>
      
      <!-- Modal Content -->
      <div class="p-4">
        <p class="text-xs text-faint uppercase tracking-wider mb-2">
          <i class="fas fa-user mr-1"></i><span id="viewReasoningRecommender"></span>'s reasoning:
        </p>
        <p id="viewReasoningText" class="text-gray-300 text-sm leading-relaxed"></p>
      </div>
    </div>
  </div>
`;

  // Component: Service Select Modal
  const serviceSelectModalComponent = () =>
    modalShell({
      id: 'serviceSelectModal',
      maxWidth: 'max-w-sm',
      title: 'Choose Service',
      body: `
      <div class="space-y-3">
        <button id="serviceSpotifyBtn" class="control-edge w-full px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-sm transition duration-200 flex items-center justify-center">
          <i class="fab fa-spotify mr-2"></i>Spotify
        </button>
        <button id="serviceTidalBtn" class="control-edge w-full px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-sm transition duration-200 flex items-center justify-center">
          <i class="fas fa-wave-square mr-2"></i>Tidal
        </button>
        <button id="serviceQobuzBtn" class="control-edge w-full px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-sm transition duration-200 flex items-center justify-center">
          <i class="fas fa-compact-disc mr-2"></i>Qobuz
        </button>
      </div>
    `,
      footer: `
        <button id="serviceCancelBtn" class="w-full btn-modal-cancel">Cancel</button>
    `,
    });

  // Component: Settings Drawer
  const settingsDrawerComponent = (user) => `
  <!-- Settings Drawer -->
  <div id="settingsDrawer" class="settings-drawer" hidden aria-hidden="true">
    <!-- Backdrop -->
    <div class="settings-drawer-backdrop"></div>
    
    <!-- Drawer Panel -->
    <div class="settings-drawer-panel">
      <!-- Header -->
      <div class="settings-drawer-header">
        <h2 class="settings-drawer-title display-title">Settings</h2>
        <button class="settings-drawer-close" aria-label="Close settings">
          <i class="fas fa-times"></i>
        </button>
      </div>
      
      <!-- Content Area -->
      <div class="settings-drawer-content">
        <!-- Category Navigation (Left) -->
        <nav class="settings-drawer-nav">
          <button data-category="account" class="settings-nav-item active">Account</button>
          <button data-category="integrations" class="settings-nav-item">Integrations</button>
          <button data-category="visual" class="settings-nav-item">Visual</button>
          <button data-category="preferences" class="settings-nav-item">Preferences</button>
          <button data-category="stats" class="settings-nav-item">Stats</button>
          ${user?.role === 'admin' ? '<button data-category="admin" class="settings-nav-item">Admin</button>' : ''}
        </nav>
        
        <!-- Category Content (Right) -->
        <div class="settings-drawer-main">
          <div id="settingsCategoryContent">
            <!-- Content loaded dynamically -->
          </div>
        </div>
        
        <!-- Bottom Action Bar (mobile only) -->
        <div id="settingsActionBar" class="settings-action-bar lg:hidden"></div>
      </div>
    </div>
  </div>
`;

  // Component: List Setup Wizard Modal
  const listSetupWizardComponent = () => `
  <div id="listSetupWizard" class="hidden fixed inset-0 modal-overlay z-60 flex items-center justify-center p-4 safe-area-modal">
    <div class="bg-gray-900 border border-gray-700 rounded-lg shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col">
      <!-- Modal Header -->
      <div class="p-6 border-b border-gray-700 shrink-0">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-full bg-red-600/20 flex items-center justify-center">
            <i class="fas fa-list-check text-accent"></i>
          </div>
          <div>
            <h3 class="display-title text-xl">Complete your lists</h3>
            <p class="text-sm text-gray-400">Set years and designate your main lists</p>
          </div>
        </div>
      </div>
      
      <!-- Modal Content - Scrollable -->
      <div class="p-6 overflow-y-auto flex-1" id="listSetupContent">
        <div class="text-center py-8 text-faint">
          <i class="fas fa-spinner fa-spin text-2xl mb-2"></i>
          <p>Loading your lists...</p>
        </div>
      </div>
      
      <!-- Modal Footer -->
      <div class="p-4 border-t border-gray-700 shrink-0 flex gap-3 justify-between">
        <button id="listSetupDismiss" class="px-4 py-2 text-gray-400 hover:text-gray-300 transition text-sm">
          Remind me later
        </button>
        <button id="listSetupSave" class="btn-primary disabled:opacity-50 disabled:cursor-not-allowed" disabled>
          <i class="fas fa-check mr-2"></i>Save Changes
        </button>
      </div>
    </div>
  </div>
`;

  // Component: Release Selection Modal (Admin only - for re-identifying albums)
  const releaseSelectionModalComponent = () => `
  <div id="releaseSelectionModal" class="hidden fixed inset-0 modal-overlay z-50 flex items-center justify-center p-4 safe-area-modal">
    <div class="bg-gray-900 border border-gray-800 rounded-lg shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
      <!-- Modal Header -->
      <div class="p-6 border-b border-gray-800 flex-shrink-0">
        <h3 class="display-title text-xl">Select correct release</h3>
        <p id="releaseSelectionSubtitle" class="text-sm text-gray-400 mt-1"></p>
      </div>
      
      <!-- Modal Content - Scrollable -->
      <div id="releaseSelectionContent" class="p-4 overflow-y-auto flex-1">
        <!-- Loading state -->
        <div id="releaseSelectionLoading" class="flex items-center justify-center py-8">
          <i class="fas fa-spinner fa-spin text-2xl text-ornament"></i>
          <span class="ml-3 text-gray-400">Searching MusicBrainz...</span>
        </div>
        <!-- Candidates will be inserted here -->
        <div id="releaseSelectionCandidates" class="hidden space-y-3"></div>
        <!-- Error state -->
        <div id="releaseSelectionError" class="hidden text-center py-8">
          <i class="fas fa-exclamation-circle text-2xl text-danger"></i>
          <p class="mt-2 text-gray-400"></p>
        </div>
      </div>
      
      <!-- Modal Footer -->
      <div class="p-4 border-t border-gray-800 flex gap-3 justify-end flex-shrink-0">
        <button 
          id="releaseSelectionCancelBtn" 
          class="btn-modal-cancel"
        >
          Cancel
        </button>
        <button 
          id="releaseSelectionConfirmBtn" 
          class="btn-primary disabled:opacity-50 disabled:cursor-not-allowed"
          disabled
        >
          Apply selection
        </button>
      </div>
    </div>
  </div>
`;

  // Component: single-album summary regeneration status.
  //
  // Deliberately has no buttons while it runs: the request is one API call the
  // admin is waiting on, so there is nothing to cancel and nothing to confirm.
  // The dismiss button is revealed only once an outcome needs acknowledging.
  const regenerateSummaryModalComponent = () => `
  <div id="regenerateSummaryModal" class="hidden fixed inset-0 modal-overlay modal-layer flex items-center justify-center p-4 safe-area-modal">
    <div class="bg-gray-900 border border-gray-800 rounded-lg shadow-2xl w-full max-w-sm">
      <div class="p-6 text-center">
        <div id="regenerateSummaryIcon" class="text-3xl text-faint">
          <i class="fas fa-spinner fa-spin"></i>
        </div>
        <h3 id="regenerateSummaryHeading" class="display-title text-xl mt-3">Regenerating summary</h3>
        <p id="regenerateSummarySubtitle" class="text-sm text-gray-400 mt-1"></p>
        <p id="regenerateSummaryDetail" class="hidden text-sm text-gray-300 mt-3"></p>
      </div>
      <div id="regenerateSummaryFooter" class="hidden p-4 border-t border-gray-800 flex justify-end">
        <button id="regenerateSummaryCloseBtn" class="btn-modal-cancel">Close</button>
      </div>
    </div>
  </div>
`;

  // Component: Modal Portal - contains all modals for proper z-index stacking above settings drawer
  const modalPortalComponent = () => `
  <div id="modalPortal">
    ${createListModalComponent()}
    ${createCollectionModalComponent()}
    ${renameListModalComponent()}
    ${addAlbumModalComponent()}
    ${importConflictModalComponent()}
    ${serviceSelectModalComponent()}
    ${confirmationModalComponent()}
    ${recommendReasoningModalComponent()}
    ${disqualificationReasonModalComponent()}
    ${viewReasoningModalComponent()}
    ${listSetupWizardComponent()}
    ${releaseSelectionModalComponent()}
    ${regenerateSummaryModalComponent()}
  </div>
`;

  return {
    contextMenusComponent,
    settingsDrawerComponent,
    modalPortalComponent,
  };
}

module.exports = {
  createSpotifyComponents,
};
