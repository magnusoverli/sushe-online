/**
 * List Navigation Module
 *
 * Handles sidebar navigation rendering, year grouping, expand/collapse state,
 * and list button interactions. Uses dependency injection for testability.
 *
 * @module list-nav
 */

import {
  buildListMenuConfig,
  configureListMenuLocks,
} from './list-menu-shared.js';
import {
  setSidebarDragActive,
  getCurrentUser as getAppCurrentUser,
  getLastSelectedList,
} from './app-state.js';
import { escapeHtml } from '../utils/html-utils.js';
import { loadSortable } from './sortable-loader.js';
import { MOBILE_DRAG_OPTIONS } from './mobile-gestures.js';
import { createCommunityListNav } from './community-list-nav.js';
import { createAotyNav } from './aoty-nav.js';
import { isGothicUi } from '../utils/ui-variant.js';
import {
  splitSidebarSections,
  buildGroupReorder,
  createSidebarSection,
  createSectionExpandStore,
  setSectionExpanded,
  SIDEBAR_SECTION_LABELS,
} from './sidebar-sections.js';

/**
 * Gothic year/collection header extras: a lock glyph beside the year (shown
 * once the year is known to be locked) and the group's list count.
 * @param {number} count - Lists in the group
 * @param {boolean} isYearGroup - Whether the group is a year group
 * @returns {{lock: string, count: string}} HTML strings
 */
export function createGroupMetaHTML(count, isYearGroup) {
  return {
    lock: isYearGroup
      ? '<i class="fas fa-lock sidebar-group-lock" aria-label="Year locked"></i>'
      : '',
    count: `<span class="sidebar-count sidebar-group-count">${Number(count) || 0}</span>`,
  };
}

/**
 * Flag year sections whose year is locked, so the header lock glyph shows.
 * @param {Iterable<HTMLElement>} sections - `.group-section.year-group` elements
 * @param {Array<number>} lockedYears - Locked years
 */
export function markLockedYearSections(sections, lockedYears) {
  const locked = new Set((lockedYears || []).map(Number));
  for (const section of sections) {
    const year = Number(section.dataset.year);
    section.toggleAttribute('data-year-locked', locked.has(year));
  }
}

/**
 * Factory function to create the list navigation module with injected dependencies
 *
 * @param {Object} deps - Dependencies
 * @param {Function} deps.getLists - Get all lists object
 * @param {Function} deps.getListMetadata - Get metadata for a list
 * @param {Function} deps.getGroups - Get all groups object
 * @param {Function} deps.getSortedGroups - Get groups sorted by sort_order
 * @param {Function} deps.getCurrentList - Get current list name
 * @param {Function} deps.selectList - Select a list
 * @param {Function} deps.hideAllContextMenus - Hide all context menus
 * @param {Function} deps.positionContextMenu - Position a context menu
 * @param {Function} deps.toggleMobileLists - Toggle mobile list panel
 * @param {Function} deps.setCurrentContextList - Set current context list
 * @param {Function} deps.setCurrentContextGroup - Set current context group for category menus
 * @param {Function} deps.apiCall - Make API calls
 * @param {Function} deps.showToast - Show toast notifications
 * @param {Function} deps.refreshGroupsAndLists - Refresh groups and lists from server
 * @param {Function} deps.yearHasRecommendations - Check if a year has recommendations
 * @param {Function} deps.getCurrentUser - Get authenticated frontend user
 * @param {Function} deps.showMobileListMenu - Show mobile list menu action sheet
 * @param {Function} deps.showMobileCategoryMenu - Show mobile category menu action sheet
 * @param {Function} deps.selectRecommendations - Select recommendations for a year
 * @param {Function} deps.getCurrentRecommendationsYear - Get active recommendations year
 * @param {Function} deps.selectCommunityList - Select a read-only community list
 * @param {Function} deps.getActiveCommunityListId - Get the active community list ID
 * @param {Function} [deps.selectAotyYear] - Show a year's Album of the Year
 * @param {Function} [deps.getActiveAotyYear] - The Album of the Year shown, or null
 * @param {Function} [deps.getLockedYears] - Resolve locked years for menus and header marks
 * @returns {Object} List navigation module API
 */
export function createListNav(deps = {}) {
  const {
    getLists,
    getListMetadata,
    getGroups,
    getSortedGroups,
    getCurrentList,
    selectList,
    hideAllContextMenus,
    positionContextMenu,
    toggleMobileLists,
    setCurrentContextList,
    setCurrentContextGroup,
    apiCall,
    showToast,
    refreshGroupsAndLists,
    yearHasRecommendations,
    getCurrentUser = () => getAppCurrentUser() || {},
    showMobileListMenu,
    showMobileCategoryMenu,
    selectRecommendations,
    getCurrentRecommendationsYear,
    selectCommunityList,
    getActiveCommunityListId = () => null,
    selectAotyYear,
    getActiveAotyYear = () => null,
    releaseMonths,
    getLockedYears,
  } = deps;

  const communityListNav = createCommunityListNav({
    apiCall,
    getCurrentUser,
    getActiveCommunityListId,
    selectCommunityList,
    toggleMobileLists,
    updateListNav: () => {
      for (const root of document.querySelectorAll(
        '[data-community-root-shell]'
      )) {
        communityListNav.renderRoot(root, !!root.closest('#mobileListNav'));
      }
    },
  });

  const sectionExpand = createSectionExpandStore({
    getScope: () => {
      const user = getCurrentUser() || {};
      return user._id || user.username || 'anonymous';
    },
  });

  // Fold or open a section in the sidebar and the drawer alike.
  function toggleSidebarSection(key, expanded) {
    sectionExpand.setExpanded(key, expanded);
    document
      .querySelectorAll(`[data-sidebar-section="${key}"]`)
      .forEach((section) => setSectionExpanded(section, expanded));
  }

  const aotyNav = createAotyNav({
    apiCall,
    getCurrentUser,
    getActiveYear: getActiveAotyYear,
    selectYear: (year) => selectAotyYear?.(year),
    showMenu: showAotyMenu,
    showMobileMenu: (year) => showMobileListMenu(null, { aotyYear: year }),
    toggleMobileLists,
  });

  // Track sortable instances for cleanup
  const sortables = new Set();
  let sortingGeneration = 0;
  const touchContainers = new WeakSet();

  function getActiveRecommendationsYear() {
    return typeof getCurrentRecommendationsYear === 'function'
      ? getCurrentRecommendationsYear()
      : null;
  }

  function isListActive(listId) {
    const activeRecommendationsYear = getActiveRecommendationsYear();

    return (
      getCurrentList() === listId &&
      !activeRecommendationsYear &&
      !getActiveCommunityListId()
    );
  }

  function isRecommendationsActive(year) {
    return (
      getActiveRecommendationsYear() === year && !getActiveCommunityListId()
    );
  }

  // ============ EXPAND STATE MANAGEMENT ============
  let hasInitializedExpandState = false;
  let expandState;

  /**
   * Get expand/collapse state from localStorage
   * @returns {Object} State object with group ID keys and boolean values
   */
  function getGroupExpandState() {
    if (expandState) return expandState;
    try {
      const state = JSON.parse(localStorage.getItem('groupExpandState'));
      if (state && typeof state === 'object' && !Array.isArray(state))
        expandState = state;
    } catch (_e) {
      // Keep the sidebar usable even without persistence.
    }
    return (expandState ??= {});
  }

  /**
   * Save expand/collapse state to localStorage
   * @param {Object} state - State object to save
   */
  function saveGroupExpandState(state) {
    expandState = state;
    try {
      localStorage.setItem('groupExpandState', JSON.stringify(state));
    } catch (_e) {
      // Silently fail if localStorage is full
    }
  }

  /**
   * Initialize expand state for the list selected during startup.
   * Only the group containing the active list is expanded; all others are collapsed.
   * @param {Array} groups - Array of group objects with lists
   * @param {Array} orphaned - Array of orphaned list objects
   * @param {string|null} preferredActiveListId - Authoritative startup list ID
   * @returns {{isYearGroup: boolean}|null} The active list's group, or null
   *   while it can't be placed yet
   */
  function initializeExpandStateForActiveList(
    groups,
    orphaned,
    preferredActiveListId = null
  ) {
    // On every page load, collapse all groups except the one containing the
    // active list.  User manual toggles during the session are saved by
    // toggleGroupSection and take effect immediately, but on the next page
    // load the state is recalculated so the active list's group is always
    // visible.

    // Determine which list will be active on load.
    // getCurrentList() may not be set yet during initial render, so fall back
    // to the same sources that loadLists() uses to pick the target list.
    let activeListId = preferredActiveListId || getCurrentList();
    if (!activeListId) {
      try {
        activeListId = localStorage.getItem('lastSelectedList');
      } catch (_error) {
        // Use the server preference when storage is unavailable.
      }
      activeListId ||= getLastSelectedList();
    }

    if (!activeListId) return null; // No active list known, keep default (all expanded)

    // Find which group contains the active list
    let activeGroupKey = null;
    let activeGroup = null;

    for (const group of groups) {
      const stateKey = group._id || group.name;
      if (group.lists.some((l) => l._id === activeListId)) {
        activeGroupKey = stateKey;
        activeGroup = group;
        break;
      }
    }

    // Check orphaned lists (they render under Collections)
    if (!activeGroupKey && orphaned.length > 0) {
      if (orphaned.some((l) => l._id === activeListId)) {
        activeGroupKey = 'orphaned';
        activeGroup = { isYearGroup: false };
      }
    }

    // Cached startup metadata may not contain the real groups yet. Do not mark
    // expansion initialized until the active list can be placed definitively.
    if (!activeGroupKey) return null;

    // Build state: only active group expanded, all others collapsed.
    // Setting all groups explicitly ensures toggleGroupSection updates work correctly.
    const state = {};
    groups.forEach((group) => {
      const stateKey = group._id || group.name;
      state[stateKey] = stateKey === activeGroupKey;
    });
    if (orphaned.length > 0) {
      state['orphaned'] = activeGroupKey === 'orphaned';
    }

    saveGroupExpandState(state);
    return { isYearGroup: !!activeGroup.isYearGroup };
  }

  /**
   * On page load, fold every sidebar section except the one holding the
   * active list: Years or Collections stays open, the other closes, and so
   * do Album of the Year and User lists. Toggles during the session persist
   * until the next load.
   * @param {{isYearGroup: boolean}} activeGroup - The active list's group
   */
  function foldSectionsAroundActiveGroup(activeGroup) {
    const activeSection = activeGroup.isYearGroup ? 'years' : 'collections';
    for (const key of Object.keys(SIDEBAR_SECTION_LABELS)) {
      sectionExpand.setExpanded(key, key === activeSection);
    }
    aotyNav.setExpanded(false);
    communityListNav.collapseRoot();
  }

  function setGroupExpanded(section, expanded, animate = false) {
    const header = section.querySelector('.group-header-btn');
    if (header.getAttribute('aria-expanded') === String(expanded)) return;
    const lists = section.querySelector('.group-lists');
    const chevron = header.querySelector('.group-chevron');
    header.setAttribute('aria-expanded', String(expanded));
    chevron?.classList.toggle('fa-chevron-right', !expanded);
    chevron?.classList.toggle('fa-chevron-down', expanded);
    lists.inert = !expanded;
    const height = animate ? `${lists.scrollHeight}px` : '';
    if (animate && !expanded) {
      lists.style.maxHeight = height;
      void lists.offsetHeight;
    }
    lists.classList.toggle('collapsed', !expanded);
    lists.style.maxHeight = expanded ? height : '';
    if (!animate || !expanded) return;

    // Release the height even if transitions are disabled. Ignore cancelled
    // animations so a quick second toggle keeps control of the new height.
    const transition = lists
      .getAnimations?.()
      .find((animation) => animation.transitionProperty === 'max-height');
    const release = () => {
      lists.style.maxHeight = '';
    };
    if (transition) transition.finished.then(release, () => {});
    else release();
  }

  // ============ LIST GROUPING ============

  /**
   * Group lists by their assigned groups
   * Lists are now keyed by _id (not name) to support duplicate names in different categories
   * @returns {Object} { groups: Array of group objects with lists, orphaned: Array }
   */
  function groupListsByGroup() {
    const lists = getLists();
    const allGroups = getGroups ? getGroups() : {};
    const sortedGroups = getSortedGroups ? getSortedGroups() : [];

    // Create a map of groupId -> lists
    const listsByGroupId = {};
    const orphaned = [];

    // lists is now keyed by listId, not name
    Object.keys(lists).forEach((listId) => {
      const meta = getListMetadata(listId);
      const groupId = meta?.groupId;

      if (groupId && allGroups[groupId]) {
        if (!listsByGroupId[groupId]) {
          listsByGroupId[groupId] = [];
        }
        // Include both _id and name for use in rendering
        listsByGroupId[groupId].push({
          _id: listId,
          name: meta?.name || 'Unknown',
          meta,
        });
      } else {
        orphaned.push({ _id: listId, name: meta?.name || 'Unknown', meta });
      }
    });

    // Sort lists within each group by sortOrder
    Object.keys(listsByGroupId).forEach((groupId) => {
      listsByGroupId[groupId].sort(
        (a, b) => (a.meta?.sortOrder || 0) - (b.meta?.sortOrder || 0)
      );
    });

    // Build the result array using sorted groups
    const groupsWithLists = sortedGroups.map((group) => ({
      ...group,
      lists: listsByGroupId[group._id] || [],
    }));

    return { groups: groupsWithLists, orphaned };
  }

  // ============ HTML GENERATION ============

  /**
   * Generate HTML for group section header
   * @param {string} name - Group name
   * @param {boolean} isExpanded - Whether section is expanded
   * @param {boolean} isYearGroup - Whether this is a year-based group
   * @param {boolean} isMobile - Whether rendering for mobile
   * @param {number} listCount - Lists in the group (shown in Gothic only)
   * @returns {string} HTML string
   */
  function createGroupHeaderHTML(name, isExpanded, isYearGroup, listCount) {
    const meta = createGroupMetaHTML(listCount, isYearGroup);
    const chevronClass = isExpanded ? 'fa-chevron-down' : 'fa-chevron-right';
    const iconClass = isYearGroup ? 'fa-calendar-alt' : 'fa-folder';

    return `
      <div class="flex items-center flex-1 min-w-0">
        <i class="fas ${chevronClass} fa-fw mr-1.5 text-xs group-chevron shrink-0" aria-hidden="true"></i>
        <i class="fas ${iconClass} mr-1.5 text-xs text-gray-300 shrink-0" aria-hidden="true"></i>
        <span class="sidebar-label">${escapeHtml(name)}</span>${meta.lock}
      </div>${isGothicUi() ? meta.count : ''}
    `;
  }

  /**
   * Generate HTML for recommendations button
   * @param {number} year - Year for recommendations
   * @param {boolean} isActive - Whether recommendations is currently selected
   * @param {boolean} isMobile - Whether rendering for mobile
   * @returns {string} HTML string
   */
  function createRecommendationsButtonHTML(year, isActive, isMobile) {
    const widthClass = isMobile ? 'flex-1' : 'w-full';
    const activeClass = isActive ? 'active' : '';

    return `
      <button data-recommendations-year="${year}" class="recommendations-btn sidebar-leaf ${widthClass} transition-colors duration-200 text-gray-300 ${activeClass}">
        <span class="sidebar-label">Recommendations</span>
        <i class="fas fa-thumbs-up sidebar-row-mark ${isMobile ? 'icon-filled' : ''} ml-1 shrink-0 text-blue-400" aria-hidden="true"></i>
        <span class="sidebar-count sidebar-count-empty" aria-hidden="true"></span>
      </button>
    `;
  }

  /**
   * Generate HTML for list button
   * @param {string} listId - List ID
   * @param {string} listName - List name (for display)
   * @param {boolean} isActive - Whether list is currently selected
   * @param {boolean} isMain - Whether list is marked as main
   * @param {boolean} isMobile - Whether rendering for mobile
   * @param {number} albumCount - Number of albums in the list
   * @returns {string} HTML string
   */
  function createListButtonHTML(
    listId,
    listName,
    isActive,
    isMain,
    isMobile,
    albumCount = 0
  ) {
    const widthClass = isMobile ? 'flex-1' : 'w-full';
    const activeClass = isActive ? 'active' : '';
    const mainBadge = isMain
      ? '<i class="fas fa-star text-yellow-500 ml-1 shrink-0 text-xs" title="Main list"></i>'
      : '';

    // List and group names are free text, so every interpolation of one is
    // escaped: unescaped, a name carrying a quote breaks out of the attribute
    // the menu handlers read back, and one carrying a tag rewrites the row.
    const safeListId = escapeHtml(listId);
    const safeListName = escapeHtml(listName);

    // Use data-list-id for the ID, keep data-list-name for display/logging purposes
    const buttonHTML = `
      <button data-list-id="${safeListId}" data-list-name="${safeListName}" class="sidebar-list-btn sidebar-leaf ${widthClass} transition-colors duration-200 text-gray-300 ${activeClass}">
        <span class="sidebar-label">${safeListName}</span>
        ${mainBadge}
        <span class="sidebar-count" title="${albumCount} albums">${albumCount}</span>
      </button>
    `;

    if (isMobile) {
      return `
        ${buttonHTML}
        <button data-list-menu-btn="${safeListId}" data-list-menu-name="${safeListName}" class="sidebar-menu-trigger no-drag" aria-label="List options">
          <i class="fas fa-ellipsis-v" aria-hidden="true"></i>
        </button>
      `;
    }

    return buttonHTML;
  }

  // ============ LIST BUTTON CREATION ============

  /**
   * Create a list button element with event handlers
   * @param {string} listId - List ID
   * @param {boolean} isMobile - Whether rendering for mobile
   * @param {HTMLElement} _container - Parent container (unused in current implementation)
   * @returns {HTMLElement} List item element
   */
  function createListButton(listId, isMobile, _container) {
    const meta = getListMetadata(listId);
    const listName = meta?.name || 'Unknown';
    const isMain = meta?.isMain || false;
    const albumCount = meta?.count ?? 0;
    const isActive = isListActive(listId);
    const li = document.createElement('li');

    if (isMobile) {
      li.className = 'sidebar-leaf-row flex items-center';
    }
    li.innerHTML = createListButtonHTML(
      listId,
      listName,
      isActive,
      isMain,
      isMobile,
      albumCount
    );

    const button = li.querySelector('[data-list-id]');
    if (isMain) button.dataset.mainList = 'true';
    const menuButton = li.querySelector('[data-list-menu-btn]');

    if (!isMobile) {
      // Desktop: attach right-click context menu
      attachDesktopContextMenu(button, listId);
    } else {
      // Mobile: attach click handler to three-dot menu button
      attachMobileMenuButton(menuButton, listId);
    }

    // Click handler for selecting the list
    button.onclick = () => {
      if (isListActive(listId)) return;

      selectList(listId);
      if (isMobile) toggleMobileLists();
    };

    return li;
  }

  // A year is a read-only aggregate. Never pass it to a list-ID operation.
  function prepareListMenu(listId, aotyYear = null) {
    hideAllContextMenus();
    setCurrentContextList(listId);
    const menu = document.getElementById('contextMenu');
    if (!menu) return null;
    const aggregate = aotyYear !== null;
    if (aggregate) menu.dataset.aggregateYear = String(aotyYear);
    else delete menu.dataset.aggregateYear;
    document
      .getElementById('ownedListActions')
      .classList.toggle('hidden', aggregate);
    document
      .getElementById('copyAotyLinkOption')
      .classList.toggle('hidden', !aggregate);
    return menu;
  }

  function showAotyMenu(year, x, y) {
    const menu = prepareListMenu(null, year);
    if (menu) positionContextMenu(menu, x, y);
  }

  /**
   * Attach desktop context menu to button
   * @param {HTMLElement} button - Button element
   * @param {string} listId - List ID
   */
  function attachDesktopContextMenu(button, listId) {
    button.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();

      const contextMenu = prepareListMenu(listId);
      if (!contextMenu) return;

      const menuConfig = buildListMenuConfig({
        listMeta: getListMetadata(listId),
        groups: getSortedGroups ? getSortedGroups() : [],
        currentUser: getCurrentUser(),
      });

      // Update the playlist option text based on user's music service
      const updatePlaylistText = document.getElementById('updatePlaylistText');
      if (updatePlaylistText) {
        updatePlaylistText.textContent = menuConfig.musicServiceText;
      }

      const toggleMainOption = document.getElementById('toggleMainOption');
      const moveListOption = document.getElementById('moveListOption');
      if (toggleMainOption) {
        configureListMenuLocks(toggleMainOption, menuConfig, getLockedYears, [
          document.getElementById('renameListOption'),
          document.getElementById('deleteListOption'),
          moveListOption,
        ]);
      }

      // Show/hide move to collection option based on whether list is in a collection
      if (moveListOption) {
        if (menuConfig.isInCollection) {
          moveListOption.classList.remove('hidden');
        } else {
          moveListOption.classList.add('hidden');
        }
      }

      // Position the menu at cursor
      positionContextMenu(contextMenu, e.clientX, e.clientY);
    });
  }

  /**
   * Attach mobile menu button handlers
   * @param {HTMLElement} menuButton - Menu button element
   * @param {string} listId - List ID
   */
  function attachMobileMenuButton(menuButton, listId) {
    if (!menuButton) return;

    // Prevent touch events from bubbling to parent
    menuButton.addEventListener(
      'touchstart',
      (e) => {
        e.stopPropagation();
      },
      { passive: true }
    );

    menuButton.addEventListener(
      'touchend',
      (e) => {
        e.stopPropagation();
      },
      { passive: true }
    );

    menuButton.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (typeof showMobileListMenu === 'function') {
        showMobileListMenu(listId);
      }
    });
  }

  // ============ GROUP SECTION RENDERING ============

  /**
   * Create a group section element
   * @param {Object} group - Group object { _id, name, year, isYearGroup, lists }
   * @param {boolean} isMobile - Whether rendering for mobile
   * @param {HTMLElement} container - Parent container
   * @returns {HTMLElement} Section element
   */
  function createGroupSection(group, isMobile, container) {
    const { _id, name, year, isYearGroup, lists: groupLists } = group;
    const expandState = getGroupExpandState();
    const stateKey = _id || name; // Use ID if available, fall back to name
    const isExpanded = expandState[stateKey] !== false; // Default to expanded

    // The virtual "orphaned" section and the auto-managed "Uncategorized"
    // collection have no user actions: both are created/removed automatically,
    // so renaming or deleting them via the menu is meaningless. Hide the menu.
    const isUncategorized = !isYearGroup && name === 'Uncategorized';
    const hasGroupMenu = Boolean(_id) && _id !== 'orphaned' && !isUncategorized;
    const listsId = `${isMobile ? 'mobile-' : ''}sidebar-group-lists-${stateKey}`;

    const section = document.createElement('div');
    section.className = `group-section ${isYearGroup ? 'year-group' : 'collection-group'}`;
    section.setAttribute('data-group-section', stateKey);
    section.setAttribute('data-group-id', _id || '');
    if (isYearGroup && year) section.dataset.year = String(year);

    // Group header - use div wrapper for proper layout with menu button
    const headerWrapper = document.createElement('div');
    headerWrapper.className = 'group-header-wrapper flex items-center min-w-0';

    const header = document.createElement('button');
    header.className =
      'group-header-btn sidebar-group-header flex-1 transition-colors duration-200 text-white justify-between';
    header.setAttribute('aria-expanded', String(isExpanded));
    header.setAttribute('aria-controls', listsId);
    header.innerHTML = createGroupHeaderHTML(
      name,
      isExpanded,
      isYearGroup,
      groupLists.length
    );

    header.onclick = (e) => {
      e.preventDefault();
      const expanded = header.getAttribute('aria-expanded') !== 'true';
      saveGroupExpandState({ ...getGroupExpandState(), [stateKey]: expanded });
      setGroupExpanded(section, expanded, true);
    };

    // Desktop: right-click context menu on header (hidden for managed sections)
    if (!isMobile && hasGroupMenu) {
      header.oncontextmenu = (e) => {
        e.preventDefault();
        e.stopPropagation();
        showCategoryContextMenu(_id, name, isYearGroup, e.clientX, e.clientY);
      };
    } else {
      header.oncontextmenu = (e) => e.preventDefault();
    }

    headerWrapper.appendChild(header);

    // Mobile category options are a sibling of the expansion button so both
    // controls retain valid semantics and independent touch targets.
    if (isMobile && hasGroupMenu) {
      const menuButton = document.createElement('button');
      menuButton.className = 'sidebar-menu-trigger category-menu-btn no-drag';
      menuButton.dataset.categoryMenuBtn = _id;
      menuButton.setAttribute('aria-label', `${name} options`);
      menuButton.innerHTML =
        '<i class="fas fa-ellipsis-v text-xs" aria-hidden="true"></i>';
      attachCategoryMenuButton(menuButton, _id, name, isYearGroup);
      headerWrapper.appendChild(menuButton);
    }

    section.appendChild(headerWrapper);

    // Lists container
    const listsContainer = document.createElement('ul');
    listsContainer.id = listsId;
    listsContainer.inert = !isExpanded;
    listsContainer.className = `group-lists sidebar-nested ${isExpanded ? '' : 'collapsed'}`;
    if (isYearGroup) {
      listsContainer.classList.add('year-lists');
      listsContainer.dataset.releaseYear = year;
    }

    groupLists.forEach(({ _id: listId }) => {
      const li = createListButton(listId, isMobile, container);
      listsContainer.appendChild(li);
    });

    // Add recommendations button at the bottom of year groups (only if recommendations exist)
    if (isYearGroup && year) {
      const hasRecs = yearHasRecommendations && yearHasRecommendations(year);
      if (hasRecs) {
        const recommendationsLi = createRecommendationsButton(year, isMobile);
        listsContainer.appendChild(recommendationsLi);
      }
    }

    section.appendChild(listsContainer);
    return section;
  }

  /**
   * Create a recommendations button element with event handlers
   * @param {number} year - Year for recommendations
   * @param {boolean} isMobile - Whether rendering for mobile
   * @returns {HTMLElement} List item element
   */
  function createRecommendationsButton(year, isMobile) {
    const isActive = isRecommendationsActive(year);

    const li = document.createElement('li');
    if (isMobile) {
      li.className = 'sidebar-leaf-row flex items-center';
    }
    li.innerHTML = createRecommendationsButtonHTML(year, isActive, isMobile);

    const button = li.querySelector('[data-recommendations-year]');

    // Click handler for selecting recommendations
    button.onclick = () => {
      if (isRecommendationsActive(year)) return;

      if (typeof selectRecommendations === 'function') {
        selectRecommendations(year);
      }
      if (isMobile && toggleMobileLists) {
        toggleMobileLists();
      }
    };

    return li;
  }

  /**
   * Show category context menu (desktop)
   * @param {string} groupId - Group ID
   * @param {string} groupName - Group name
   * @param {boolean} isYearGroup - Whether this is a year group
   * @param {number} x - X position
   * @param {number} y - Y position
   */
  function showCategoryContextMenu(groupId, groupName, isYearGroup, x, y) {
    // Don't show menu for virtual "Uncategorized" group (orphaned lists)
    if (groupId === 'orphaned') {
      return;
    }

    hideAllContextMenus();

    if (setCurrentContextGroup) {
      setCurrentContextGroup({ id: groupId, name: groupName, isYearGroup });
    }

    const contextMenu = document.getElementById('categoryContextMenu');
    if (!contextMenu) return;

    // Update menu options based on group type
    const deleteOption = document.getElementById('deleteCategoryOption');
    const renameOption = document.getElementById('renameCategoryOption');

    if (deleteOption) {
      // Year groups can't be manually deleted
      if (isYearGroup) {
        deleteOption.classList.add('hidden');
      } else {
        deleteOption.classList.remove('hidden');
      }
    }

    if (renameOption) {
      // Year groups can't be renamed (name must match year)
      if (isYearGroup) {
        renameOption.classList.add('hidden');
      } else {
        renameOption.classList.remove('hidden');
      }
    }

    positionContextMenu(contextMenu, x, y);
  }

  /**
   * Attach mobile menu button handlers for category
   * @param {HTMLElement} menuButton - Menu button element
   * @param {string} groupId - Group ID
   * @param {string} groupName - Group name
   * @param {boolean} isYearGroup - Whether this is a year group
   */
  function attachCategoryMenuButton(
    menuButton,
    groupId,
    groupName,
    isYearGroup
  ) {
    if (!menuButton) return;

    // Don't attach menu for virtual "Uncategorized" group (orphaned lists)
    if (groupId === 'orphaned') {
      return;
    }

    // Prevent touch events from bubbling to parent (which would toggle expand)
    menuButton.addEventListener(
      'touchstart',
      (e) => {
        e.stopPropagation();
      },
      { passive: true }
    );

    menuButton.addEventListener(
      'touchend',
      (e) => {
        e.stopPropagation();
      },
      { passive: true }
    );

    menuButton.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (typeof showMobileCategoryMenu === 'function') {
        showMobileCategoryMenu(groupId, groupName, isYearGroup);
      }
    });
  }

  // ============ MAIN RENDER FUNCTION ============

  function prepareSections(initialActiveListId = null) {
    if (!getGroups || !getSortedGroups) return null;
    const { groups, orphaned } = groupListsByGroup();
    if (initialActiveListId || !hasInitializedExpandState) {
      const activeGroup = initializeExpandStateForActiveList(
        groups,
        orphaned,
        initialActiveListId
      );
      hasInitializedExpandState = !!activeGroup;
      if (activeGroup) foldSectionsAroundActiveGroup(activeGroup);
    }
    const sections = groups.filter(
      (group) => group.lists.length || !group.isYearGroup
    );
    if (orphaned.length > 0) {
      sections.push({
        _id: 'orphaned',
        name: 'Uncategorized',
        year: null,
        isYearGroup: false,
        lists: orphaned,
      });
    }
    return sections;
  }

  function renderListItems(
    container,
    isMobile = false,
    sections = prepareSections()
  ) {
    container.innerHTML = '';
    if (!sections) return;
    const { years, collections } = splitSidebarSections(sections);
    const idPrefix = isMobile ? 'mobile-' : '';
    for (const [key, groups] of [
      ['years', years],
      ['collections', collections],
    ]) {
      if (!groups.length) continue;
      const elements = groups.map((group) =>
        createGroupSection(group, isMobile, container)
      );
      container.appendChild(
        createSidebarSection(document, key, elements, {
          idPrefix,
          expanded: sectionExpand.isExpanded(key),
          onToggle: toggleSidebarSection,
        })
      );
    }
    aotyNav.appendRoot(container, isMobile);
    communityListNav.appendCommunityRoot(container, isMobile);
  }

  /**
   * Update sidebar navigation with year tree view
   */
  function updateListNav(initialActiveListId = null) {
    const sections = prepareSections(initialActiveListId);
    if (initialActiveListId) communityListNav.collapseRoot();

    const nav = document.getElementById('listNav');
    const mobileNav = document.getElementById('mobileListNav');

    // Clean up existing sortables before re-rendering
    destroySortables();

    if (nav) renderListItems(nav, false, sections);
    if (mobileNav) renderListItems(mobileNav, true, sections);
    releaseMonths?.refreshSections();
    refreshYearLockMarks([nav, mobileNav]);

    // Initialize drag-and-drop for both desktop and mobile
    if (nav && apiCall) {
      initializeDragAndDrop(nav, false);
    }
    if (mobileNav && apiCall) {
      initializeDragAndDrop(mobileNav, true);
    }

    // Cache list names locally for faster startup
    cacheListNames();
  }

  /**
   * Flag locked year sections once the locked years are known.
   * @param {Array<HTMLElement|null>} [containers] - Sidebar containers
   */
  function refreshYearLockMarks(
    containers = [
      document.getElementById('listNav'),
      document.getElementById('mobileListNav'),
    ]
  ) {
    if (typeof getLockedYears !== 'function') return;
    Promise.resolve(getLockedYears())
      .then((years) => {
        containers.forEach((container) => {
          if (!container) return;
          markLockedYearSections(
            container.querySelectorAll('.group-section.year-group'),
            years
          );
        });
      })
      .catch(() => {});
  }

  // ============ DRAG AND DROP ============

  /**
   * Destroy all sortable instances
   */
  function destroySortables() {
    sortingGeneration++;
    sortables.forEach((sortable) => sortable.destroy());
    sortables.clear();
  }

  /**
   * Initialize drag-and-drop for the sidebar
   * @param {HTMLElement} container - The sidebar container
   * @param {boolean} isMobile - Whether this is mobile view
   */
  function initializeDragAndDrop(container, isMobile = false) {
    const generation = sortingGeneration;
    loadSortable()
      .then(() => {
        if (generation !== sortingGeneration) return;
        initializeDragAndDropAfterLoad(container, isMobile);
      })
      .catch((error) => {
        console.warn('SortableJS not loaded, drag-and-drop disabled', error);
      });
  }

  function initializeDragAndDropAfterLoad(container, isMobile = false) {
    // Initialize sortable for groups (reorder groups)
    initializeGroupsSortable(container, isMobile);

    // Initialize sortable for lists within each group
    const groupSections = container.querySelectorAll('.group-section');
    groupSections.forEach((section) => {
      const groupId = section.getAttribute('data-group-id');
      if (groupId) {
        initializeListsSortable(section, groupId, isMobile);
      }
    });

    // Mobile: handle scroll vs drag conflict
    if (isMobile) {
      setupMobileTouchHandling(container);
    }
  }

  /**
   * Setup mobile touch handling for scroll vs drag conflict
   * Allows scrolling for the first 200ms, then blocks it for drag
   * @param {HTMLElement} container - The sidebar container
   */
  function setupMobileTouchHandling(container) {
    if (touchContainers.has(container)) return;
    touchContainers.add(container);
    const SCROLL_GRACE_PERIOD = 200; // ms - allow scroll during this initial period
    let touchState = null;

    const onTouchStart = (e) => {
      const item = e.target.closest('.group-section, .group-lists > li');
      if (
        !item ||
        e.target.closest(
          'button, .no-drag, [data-list-menu-btn], [data-category-menu-btn]'
        )
      ) {
        return;
      }
      touchState = { startTime: Date.now() };
    };

    const onTouchMove = (e) => {
      if (!touchState) return;
      const elapsed = Date.now() - touchState.startTime;
      // Allow scroll during grace period, block after (for drag)
      if (elapsed >= SCROLL_GRACE_PERIOD) {
        e.preventDefault();
      }
    };

    const onTouchEnd = () => {
      touchState = null;
    };

    // Use passive for start/end, non-passive for move to allow preventDefault
    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', onTouchEnd, { passive: true });
  }

  /**
   * Initialize sortable for reordering groups
   * @param {HTMLElement} container - The sidebar container
   * @param {boolean} isMobile - Whether this is mobile view
   */
  function initializeGroupsSortable(container, isMobile = false) {
    const mobileOptions = isMobile ? MOBILE_DRAG_OPTIONS : {};
    // Years keep a fixed newest-first order; only collections are reordered.
    const collectionsContainer = container.querySelector(
      '[data-sidebar-section="collections"] .sidebar-section-groups'
    );
    if (!collectionsContainer) return;

    const sortable = new window.Sortable(collectionsContainer, {
      animation: 150,
      handle: '.group-header-wrapper', // Drag by the header wrapper, not entire section
      draggable: '.group-section',
      ghostClass: 'sortable-ghost',
      chosenClass: 'sortable-chosen',
      dragClass: 'sortable-drag',
      filter:
        '.group-lists, .category-menu-btn, [data-category-menu-btn], .no-drag', // Exclude list items and menu buttons
      preventOnFilter: false,
      ...mobileOptions,
      onStart: function (evt) {
        // Mobile haptic feedback
        if (isMobile && navigator.vibrate) {
          navigator.vibrate(50);
        }
        evt.item.classList.add('sidebar-dragging');
        setSidebarDragActive(true);
      },
      onEnd: async (evt) => {
        evt.item.classList.remove('sidebar-dragging');
        setSidebarDragActive(false);

        if (evt.oldIndex === evt.newIndex) return;

        const collectionOrder = Array.from(
          collectionsContainer.querySelectorAll('.group-section')
        )
          .map((s) => s.getAttribute('data-group-id'))
          .filter((id) => id && id !== 'orphaned');
        const newOrder = buildGroupReorder(getSortedGroups(), collectionOrder);

        try {
          await apiCall('/api/groups/reorder', {
            method: 'POST',
            body: JSON.stringify({ order: newOrder }),
          });

          // Update local state
          if (refreshGroupsAndLists) {
            await refreshGroupsAndLists();
          }
        } catch (err) {
          console.error('Failed to reorder groups:', err);
          if (showToast) {
            showToast('Failed to reorder groups', 'error');
          }
          // Refresh to restore original order
          updateListNav();
        }
      },
    });
    sortables.add(sortable);
  }

  /**
   * Initialize sortable for reordering lists within a group
   * @param {HTMLElement} section - The group section element
   * @param {string} groupId - The group ID
   * @param {boolean} isMobile - Whether this is mobile view
   */
  function initializeListsSortable(section, groupId, isMobile = false) {
    const listsContainer = section.querySelector('.group-lists');
    if (!listsContainer) return;

    const mobileOptions = isMobile ? MOBILE_DRAG_OPTIONS : {};

    const sortable = new window.Sortable(listsContainer, {
      group: 'lists', // Allow dragging between groups
      animation: 150,
      handle: '.sidebar-list-btn',
      draggable: 'li',
      ghostClass: 'sortable-ghost',
      chosenClass: 'sortable-chosen',
      dragClass: 'sortable-drag',
      filter:
        '[data-list-menu-btn], .no-drag, [data-year-locked] [data-main-list]',
      preventOnFilter: false,
      ...mobileOptions,
      onMove: ({ dragged, to }) =>
        !(
          dragged.querySelector('[data-main-list]') &&
          to.closest('[data-year-locked]')
        ),
      onStart: function (evt) {
        // Mobile haptic feedback
        if (isMobile && navigator.vibrate) {
          navigator.vibrate(50);
        }
        evt.item.classList.add('sidebar-list-dragging');
        setSidebarDragActive(true);
      },
      onEnd: async (evt) => {
        evt.item.classList.remove('sidebar-list-dragging');
        setSidebarDragActive(false);

        const listId = evt.item
          .querySelector('[data-list-id]')
          ?.getAttribute('data-list-id');
        if (!listId) return;

        const fromGroupId = evt.from
          .closest('.group-section')
          ?.getAttribute('data-group-id');
        const toGroupId = evt.to
          .closest('.group-section')
          ?.getAttribute('data-group-id');

        // Check if moved to a different group
        if (fromGroupId !== toGroupId && toGroupId) {
          // Move list to new group
          try {
            await apiCall(`/api/lists/${encodeURIComponent(listId)}/move`, {
              method: 'POST',
              body: JSON.stringify({ groupId: toGroupId }),
            });

            if (showToast) {
              showToast('List moved successfully', 'success');
            }

            // Refresh to update state
            if (refreshGroupsAndLists) {
              await refreshGroupsAndLists();
            }
          } catch (err) {
            console.error('Failed to move list:', err);
            if (showToast) {
              showToast('Failed to move list', 'error');
            }
            updateListNav();
          }
        } else if (toGroupId && evt.oldIndex !== evt.newIndex) {
          // Reorder within the same group
          const listItems = evt.to.querySelectorAll('li');
          const newOrder = Array.from(listItems)
            .map((li) =>
              li.querySelector('[data-list-id]')?.getAttribute('data-list-id')
            )
            .filter(Boolean);

          try {
            await apiCall('/api/lists/reorder', {
              method: 'POST',
              body: JSON.stringify({ groupId: toGroupId, order: newOrder }),
            });

            // Update local state
            if (refreshGroupsAndLists) {
              await refreshGroupsAndLists();
            }
          } catch (err) {
            console.error('Failed to reorder lists:', err);
            if (showToast) {
              showToast('Failed to reorder lists', 'error');
            }
            updateListNav();
          }
        }
      },
    });

    sortables.add(sortable);
  }

  /**
   * Cache list names to localStorage
   */
  function cacheListNames() {
    const lists = getLists();
    try {
      localStorage.setItem(
        'cachedListNames',
        JSON.stringify(Object.keys(lists))
      );
    } catch (e) {
      // Handle quota exceeded error gracefully
      if (e.name === 'QuotaExceededError') {
        console.warn('LocalStorage quota exceeded, skipping cache');
        // Attempt to free up space by removing old cache entries
        try {
          const keysToRemove = [];
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (
              key &&
              (key.startsWith('lists_cache') ||
                key.startsWith('lastSelectedListData_'))
            ) {
              keysToRemove.push(key);
            }
          }
          keysToRemove.forEach((key) => localStorage.removeItem(key));
        } catch (cleanupErr) {
          console.warn('Failed to cleanup localStorage:', cleanupErr);
        }
      } else {
        console.warn('Failed to cache list names', e);
      }
    }
  }

  /**
   * Update only the active state in sidebar (optimized - no DOM rebuild)
   * @param {string} activeListId - ID of the active list
   * @param {number|null} activeRecommendationsYear - Year if recommendations is active
   */
  function updateListNavActiveState(
    activeListId,
    activeRecommendationsYear = null,
    activeCommunityListId = getActiveCommunityListId()
  ) {
    const nav = document.getElementById('listNav');
    const mobileNav = document.getElementById('mobileListNav');

    const updateActiveState = (container) => {
      if (!container) return;

      // Find only list buttons (those with data-list-id attribute)
      const buttons = container.querySelectorAll('[data-list-id]');
      buttons.forEach((button) => {
        const listId = button.dataset.listId;
        if (!listId) return;

        const isActive =
          listId === activeListId &&
          !activeRecommendationsYear &&
          !activeCommunityListId;

        // Toggle active class - background is handled by ::before pseudo-element in CSS
        if (isActive) {
          button.classList.add('active');
        } else {
          button.classList.remove('active');
        }
      });

      // Update recommendations buttons active state
      const recommendationsButtons = container.querySelectorAll(
        '[data-recommendations-year]'
      );
      recommendationsButtons.forEach((button) => {
        const year = parseInt(button.dataset.recommendationsYear, 10);
        const isActive =
          activeRecommendationsYear === year && !activeCommunityListId;

        if (isActive) {
          button.classList.add('active');
        } else {
          button.classList.remove('active');
        }
      });

      communityListNav.updateActiveState(container, activeCommunityListId);
      aotyNav.updateActiveState(container);
      releaseMonths?.updateActiveState(container);
    };

    updateActiveState(nav);
    updateActiveState(mobileNav);
  }

  // Reopening the drawer needs only a disclosure update. Preserve rows,
  // scroll position and Sortable instances, including for recommendations.
  function collapseGroupsForActiveList() {
    const nav = document.getElementById('mobileListNav');
    const active = nav
      ?.querySelector('.group-section .sidebar-leaf.active')
      ?.closest('.group-section');
    if (!active) return;
    const state = {};
    for (const section of nav.querySelectorAll('[data-group-section]')) {
      state[section.dataset.groupSection] = section === active;
      setGroupExpanded(section, section === active);
    }
    saveGroupExpandState(state);
  }

  function refreshCommunityLists() {
    return communityListNav.refreshSummaries();
  }

  function updateAotyActiveState() {
    for (const container of [
      document.getElementById('listNav'),
      document.getElementById('mobileListNav'),
    ]) {
      aotyNav.updateActiveState(container);
    }
  }

  // Return public API
  return {
    updateListNav,
    updateListNavActiveState,
    collapseGroupsForActiveList,
    refreshCommunityLists,
    refreshAotyYears: () => aotyNav.refresh(),
    showAotyMenu,
    updateAotyActiveState,
    refreshYearLockMarks,
    createGroupHeaderHTML,
    createListButtonHTML,
    createRecommendationsButtonHTML,
    createListButton,
    createRecommendationsButton,
    renderListItems,
  };
}
