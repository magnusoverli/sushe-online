/* eslint-disable max-lines-per-function */

const {
  dialogChoice,
  dialogEyebrow,
  dialogSubject,
} = require('../utils/dialog-shell.mjs');

function createSpotifyComponents(deps) {
  const { modalShell, menuItem } = deps;

  // Component: Import Conflict Modal
  const importConflictModalComponent = () => `
  ${modalShell({
    id: 'importConflictModal',
    size: 'sm',
    eyebrow: dialogEyebrow('Import', '', 'conflictListName'),
    title: 'List already exists',
    body: `
      <p class="dialog-text">You already have a list with this name. What would you like to do?</p>
      <div class="dialog-choices">
        ${dialogChoice('importOverwriteBtn', 'Overwrite existing list', 'Replace the current list with the imported one')}
        ${dialogChoice('importRenameBtn', 'Rename import', 'Save it under a different name')}
        ${dialogChoice('importMergeBtn', 'Merge lists', 'Add the imported albums to the existing list')}
      </div>
    `,
    footer: `<button type="button" id="importCancelBtn" class="btn-modal-cancel">Cancel import</button>`,
  })}

  ${modalShell({
    id: 'importRenameModal',
    size: 'sm',
    eyebrow: dialogEyebrow('Import', '', 'originalImportName'),
    title: 'Choose a new name',
    body: `
      <div class="dialog-field">
        <label class="form-label" for="importNewName">New list name</label>
        <input type="text" id="importNewName" placeholder="Enter new name..." class="form-input-modal" maxlength="50">
        <p class="dialog-hint-text">Choose a unique name for the imported list</p>
      </div>
    `,
    footer: `
      <button type="button" id="cancelImportRenameBtn" class="btn-modal-cancel">Cancel</button>
      <button type="button" id="confirmImportRenameBtn" class="btn-primary">Import with new name</button>
    `,
  })}
`;

  // Component: Context Menus
  const contextMenusComponent = () => `
  <!-- Context Menu for Lists -->
  <div id="contextMenu" class="hidden fixed bg-gray-800 border border-gray-700 rounded-md shadow-lg py-1 z-50">
    ${menuItem({ id: 'downloadListOption', icon: 'fa-download', label: 'Download List...', hasSubmenu: true })}
    ${menuItem({ id: 'copyAotyLinkOption', icon: 'fa-link', label: 'Copy Link', hidden: true })}
    <div id="ownedListActions">
      ${menuItem({ id: 'renameListOption', icon: 'fa-edit', label: 'Edit Details' })}
      ${menuItem({ id: 'toggleMainOption', icon: 'fa-star', label: '<span id="toggleMainText">Set as Main</span>' })}
      ${menuItem({ id: 'updatePlaylistOption', icon: 'fa-paper-plane', label: '<span id="updatePlaylistText">Send to Music Service</span>' })}
      ${menuItem({ id: 'listeningRoomShareOption', icon: 'fa-link', label: 'Share to Doom Room' })}
      ${menuItem({ id: 'moveListOption', icon: 'fa-folder-open', label: 'Move to Collection', hasSubmenu: true })}
      ${menuItem({ id: 'deleteListOption', icon: 'fa-trash', label: 'Delete List', hoverColor: 'hover:text-danger' })}
    </div>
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
  const createListModalComponent = () =>
    modalShell({
      id: 'createListModal',
      size: 'sm',
      eyebrow: dialogEyebrow('New list'),
      title: 'Create list',
      body: `
        <div class="dialog-field">
          <label class="form-label" for="newListName">Name <span class="text-danger">*</span></label>
          <input type="text" id="newListName" placeholder="Enter list name..." class="form-input-modal" maxlength="50">
        </div>
        <div class="dialog-field">
          <label class="form-label" for="newListCategory">Category <span class="text-danger">*</span></label>
          <select id="newListCategory" class="form-input-modal cursor-pointer">
            <option value="" disabled selected>Select a category...</option>
          </select>
          <p class="dialog-hint-text">A year, or a collection for lists without one</p>
        </div>
        <div id="newYearInputContainer" class="dialog-field hidden">
          <label class="form-label" for="newYearInput">New year</label>
          <input type="number" id="newYearInput" placeholder="e.g. 2025" class="form-input-modal" min="1000" max="9999">
        </div>
        <div id="newCollectionInputContainer" class="dialog-field hidden">
          <label class="form-label" for="newCollectionInput">Collection name</label>
          <input type="text" id="newCollectionInput" placeholder="e.g. Favorites, To Review..." class="form-input-modal" maxlength="50">
        </div>
        <p id="createCategoryError" class="dialog-error hidden"></p>
      `,
      footer: `
        <button type="button" id="cancelCreateBtn" class="btn-modal-cancel">Cancel</button>
        <button type="button" id="confirmCreateBtn" class="btn-primary">Create list</button>
      `,
    });

  // Component: Create Collection Modal
  const createCollectionModalComponent = () =>
    modalShell({
      id: 'createCollectionModal',
      size: 'sm',
      eyebrow: dialogEyebrow('New collection'),
      title: 'Create collection',
      body: `
        <p class="dialog-text-quiet">Collections hold lists that don't belong to a year.</p>
        <div class="dialog-field">
          <label class="form-label" for="newCollectionName">Name <span class="text-danger">*</span></label>
          <input type="text" id="newCollectionName" placeholder="e.g. Favorites, To Review, Throwbacks..." class="form-input-modal" maxlength="50">
          <p class="dialog-hint-text">A unique name that isn't a year</p>
          <p id="createCollectionError" class="dialog-error hidden"></p>
        </div>
      `,
      footer: `
        <button type="button" id="cancelCreateCollectionBtn" class="btn-modal-cancel">Cancel</button>
        <button type="button" id="confirmCreateCollectionBtn" class="btn-primary">Create collection</button>
      `,
    });

  // Component: Edit List Details Modal (formerly Rename List Modal)
  const renameListModalComponent = () =>
    modalShell({
      id: 'renameListModal',
      size: 'sm',
      eyebrow: dialogEyebrow('Edit list', '', 'currentListName'),
      title: 'List details',
      body: `
        <div class="dialog-row">
          <div class="dialog-field">
            <label class="form-label" for="newListNameInput">Name</label>
            <input type="text" id="newListNameInput" placeholder="Enter new name..." class="form-input-modal" maxlength="50">
          </div>
          <div class="dialog-field">
            <label class="form-label" for="editListYear">Year</label>
            <input type="number" id="editListYear" placeholder="None" class="form-input-modal" min="1000" max="9999">
          </div>
        </div>
        <p class="dialog-hint-text">Leave the year empty to remove it from the list.</p>
        <p id="editYearError" class="dialog-error hidden"></p>
      `,
      footer: `
        <button type="button" id="cancelRenameBtn" class="btn-modal-cancel">Cancel</button>
        <button type="button" id="confirmRenameBtn" class="btn-primary">Save changes</button>
      `,
    });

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
      size: 'sm',
      eyebrowId: 'confirmationEyebrow',
      title: 'Confirm action',
      titleId: 'confirmationTitle',
      role: 'alertdialog',
      body: `
        <p id="confirmationMessage" class="dialog-text"></p>
        <p id="confirmationSubMessage" class="dialog-text-quiet"></p>
        <div id="confirmationCheckboxContainer" class="hidden">
          <label class="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" id="confirmationCheckbox" class="app-checkbox mt-1" />
            <span id="confirmationCheckboxLabel" class="dialog-text-quiet select-none"></span>
          </label>
        </div>
      `,
      hint: 'Esc to cancel',
      footer: `
        <button type="button" id="confirmationCancelBtn" class="btn-modal-cancel">Cancel</button>
        <button type="button" id="confirmationConfirmBtn" class="btn-danger">Remove</button>
      `,
    });

  // Component: Recommendation Reasoning Modal
  const recommendReasoningModalComponent = () =>
    modalShell({
      id: 'recommendReasoningModal',
      size: 'sm',
      eyebrow: dialogEyebrow('Recommend'),
      title: 'Why this album?',
      body: `
        ${dialogSubject('reasoning')}
        <div class="dialog-field">
          <label class="form-label" for="reasoningText">Your reasoning <span class="text-danger">*</span></label>
          <textarea id="reasoningText" rows="4" maxlength="300" class="form-input-modal resize-none"
            placeholder="Tell others why they should listen to this album..."></textarea>
          <div class="flex justify-between gap-3">
            <p id="reasoningError" class="dialog-error hidden">Reasoning is required</p>
            <p class="dialog-hint-text ml-auto"><span id="reasoningCharCount">0</span> / 300</p>
          </div>
        </div>
      `,
      footer: `
        <button type="button" id="reasoningCancelBtn" class="btn-modal-cancel">Cancel</button>
        <button type="button" id="reasoningSubmitBtn" class="btn-primary">Recommend</button>
      `,
    });

  const disqualificationReasonModalComponent = () =>
    modalShell({
      id: 'disqualificationReasonModal',
      size: 'sm',
      eyebrow: dialogEyebrow('Ranking'),
      title: 'Disqualify album',
      body: `
        <p id="disqualificationAlbumName" class="dialog-text"></p>
        <div class="dialog-field">
          <label class="form-label" for="disqualificationReason">Reason <span class="text-faint normal-case tracking-normal">(optional)</span></label>
          <textarea id="disqualificationReason" rows="3" maxlength="1000" class="form-input-modal resize-none"
            placeholder="Why should this item be excluded?"></textarea>
          <p class="dialog-hint-text">The reason will be visible with the list item.</p>
        </div>
      `,
      footer: `
        <button type="button" id="disqualificationReasonCancelBtn" class="btn-modal-cancel">Cancel</button>
        <button type="button" id="disqualificationReasonSubmitBtn" class="btn-danger">Disqualify</button>
      `,
    });

  // Component: View Reasoning Modal (read-only)
  const viewReasoningModalComponent = () =>
    modalShell({
      id: 'viewReasoningModal',
      size: 'sm',
      eyebrow: dialogEyebrow('Recommended by', '', 'viewReasoningRecommender'),
      title: 'Why this album',
      body: `
        ${dialogSubject('viewReasoning')}
        <p id="viewReasoningText" class="dialog-text"></p>
      `,
      footer: `<button type="button" id="viewReasoningCloseBtn" class="btn-modal-cancel">Close</button>`,
    });

  // Component: Service Select Modal
  const serviceSelectModalComponent = () =>
    modalShell({
      id: 'serviceSelectModal',
      size: 'sm',
      eyebrow: dialogEyebrow('Play'),
      title: 'Choose service',
      body: `
        <div class="dialog-choices">
          ${dialogChoice('serviceSpotifyBtn', 'Spotify', '', 'fab fa-spotify')}
          ${dialogChoice('serviceTidalBtn', 'Tidal', '', 'fas fa-wave-square')}
          ${dialogChoice('serviceQobuzBtn', 'Qobuz', '', 'fas fa-compact-disc')}
        </div>
      `,
      footer: `<button type="button" id="serviceCancelBtn" class="btn-modal-cancel">Cancel</button>`,
    });

  // Component: Settings Drawer
  const settingsDrawerComponent = (user) => `
  <!-- Settings Drawer -->
  <div id="settingsDrawer" class="settings-drawer" hidden aria-hidden="true">
    <!-- Backdrop -->
    <div class="settings-drawer-backdrop"></div>
    
    <!-- Drawer Panel -->
    <div class="settings-drawer-panel" role="dialog" aria-modal="true" aria-labelledby="settingsDrawerTitle">
      <!-- Header -->
      <div class="settings-drawer-header">
        <h2 id="settingsDrawerTitle" class="settings-drawer-title display-title">Settings</h2>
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
  const listSetupWizardComponent = () =>
    modalShell({
      id: 'listSetupWizard',
      size: 'md',
      eyebrow: dialogEyebrow('Your lists'),
      title: 'Complete your lists',
      bodyId: 'listSetupContent',
      body: `<p class="dialog-text-quiet"><i class="fas fa-spinner fa-spin mr-2"></i>Loading your lists...</p>`,
      footer: `
        <button type="button" id="listSetupDismiss" class="btn-modal-cancel">Remind me later</button>
        <button type="button" id="listSetupSave" class="btn-primary" disabled>Save changes</button>
      `,
      hint: false,
    });

  // Component: Release Selection Modal (Admin only - for re-identifying albums)
  const releaseSelectionModalComponent = () =>
    modalShell({
      id: 'releaseSelectionModal',
      size: 'lg',
      eyebrow: dialogEyebrow('Re-identify', '', 'releaseSelectionSubtitle'),
      title: 'Select the correct release',
      bodyId: 'releaseSelectionContent',
      body: `
        <div id="releaseSelectionLoading" class="flex items-center justify-center py-8">
          <i class="fas fa-spinner fa-spin text-2xl text-ornament"></i>
          <span class="ml-3 dialog-text-quiet">Searching MusicBrainz...</span>
        </div>
        <div id="releaseSelectionCandidates" class="hidden space-y-3"></div>
        <div id="releaseSelectionError" class="hidden text-center py-8">
          <i class="fas fa-exclamation-circle text-2xl text-danger"></i>
          <p class="mt-2 dialog-text-quiet"></p>
        </div>
      `,
      footer: `
        <button type="button" id="releaseSelectionCancelBtn" class="btn-modal-cancel">Cancel</button>
        <button type="button" id="releaseSelectionConfirmBtn" class="btn-primary" disabled>Apply selection</button>
      `,
    });

  // Component: single-album summary regeneration status.
  //
  // Its only action, Close, is revealed once an outcome needs acknowledging;
  // the header's close button dismisses it at any time.
  const regenerateSummaryModalComponent = () =>
    modalShell({
      id: 'regenerateSummaryModal',
      size: 'sm',
      eyebrow: dialogEyebrow('Album summary'),
      title: 'Regenerating summary',
      titleId: 'regenerateSummaryHeading',
      body: `
        <div class="flex items-start gap-4">
          <div id="regenerateSummaryIcon" class="text-3xl text-faint"><i class="fas fa-spinner fa-spin"></i></div>
          <div class="flex flex-col gap-2 min-w-0">
            <p id="regenerateSummarySubtitle" class="dialog-text"></p>
            <p id="regenerateSummaryDetail" class="hidden dialog-text-quiet"></p>
          </div>
        </div>
      `,
      footerId: 'regenerateSummaryFooter',
      footerClass: 'hidden',
      footer: `<button type="button" id="regenerateSummaryCloseBtn" class="btn-modal-cancel">Close</button>`,
    });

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
