import { placeSubmenu } from '../utils/submenu-position.js';
import { isMobileViewport, onViewportChange } from '../utils/viewport.js';
import { stateEvents } from './state-events.js';
import { createContextSubmenuController } from '../utils/context-submenu-controller.js';
import { setYearLockDisabled } from './list-lock-controls.js';
import {
  formatInUserListsTooltip as formatInUserListsTooltipBase,
  formatInUserListsAriaLabel,
} from './recommendations-list-tooltips.js';
import {
  renderDesktopAlbumCell,
  renderDesktopArtistCell,
  renderDesktopCoverCell,
  renderDesktopGenreCell,
  renderMobileArtistRow,
  renderMobileCoverSection,
  renderMobileGenreRow,
  renderMobileTitleRow,
} from './album-display/render-parts.js';
import { createAlbumDisplayShared } from './album-display-shared.js';
import { getCurrentUser } from './app-state.js';
import { EMPTY_FIELD_CLASS } from './album-display/empty-field.js';
import { createGothicListHead } from './album-display/gothic-list-head.js';
import { isGothicUi } from '../utils/ui-variant.js';

const { loadCoverImages: initializeRecommendationCovers } =
  createAlbumDisplayShared({
    computeGridTemplate: () => '',
    getVisibleColumns: () => [],
    getToggleableColumns: () => [],
    isColumnVisible: () => true,
  });

/**
 * Recommendations Module
 *
 * Handles all recommendation UI: viewing, displaying, context menus,
 * mobile action sheets, and adding recommendations to lists.
 *
 * @param {Object} deps - External dependencies injected from app.js
 * @returns {Object} Public API
 */
export function playRecommendationAlbum(rec, playAlbumByMetadata, showToast) {
  if (!rec?.artist || !rec?.album) {
    showToast('Could not find album data', 'error');
    return;
  }

  if (typeof playAlbumByMetadata !== 'function') {
    showToast('Playback is not available right now', 'error');
    return;
  }

  playAlbumByMetadata(rec.artist, rec.album, {
    albumId: rec.album_id,
    releaseDate: rec.release_date,
  });
}

export function createRecommendations(deps = {}) {
  const {
    apiCall,
    showToast,
    showConfirmation,
    showReasoningModal,
    showViewReasoningModal,
    escapeHtml,
    escapeHtmlAttr = escapeHtml,
    positionContextMenu,
    createActionSheet,
    groupListsByYear,
    editRecommendationReasoning,
    removeRecommendation,
    getListData,
    setListData,
    getLists,
    isListLockedSync = () => false,
    getLockedYears = async () => [],
    getCurrentListId,
    setCurrentListId,
    getCurrentRecommendationsYear,
    setCurrentRecommendationsYear,
    getRealtimeSyncModuleInstance,
    hideAllContextMenus,
    updateListNavActiveState,
    updateHeaderTitle,
    showLoadingSpinner,
    refreshRecommendationYears,
    playAlbumByMetadata,
    showPlayAlbumSubmenuForAlbum,
    createContextSubmenuController:
      makeContextSubmenuController = createContextSubmenuController,
  } = deps;

  // ============ PRIVATE STATE ============

  /** Current recommendation context for context menu: { rec, year } */
  let currentRecommendationContext = null;
  let requestGeneration = 0;
  let visibleRecommendations = null;

  /** Currently highlighted year in add-to-list recommendation submenu */
  let currentRecommendationAddHighlightedYear = null;

  /** Timeout for hiding recommendation add-to-list submenu */
  let recommendationAddListsHideTimeout = null;

  /** Shared submenu controller instance for recommendation context menu */
  let recommendationSubmenuController = null;

  /** Active recommendation-detail tooltip + trigger (reasoning/lists) */
  let activeReasoningTooltip = null;
  let activeReasoningTrigger = null;
  let reasoningTooltipHideTimeout = null;
  let reasoningTooltipRemoveTimeout = null;
  let reasoningTooltipGlobalHandlersBound = false;
  const REASONING_TOOLTIP_HIDE_DELAY = 80;

  function formatReasoningHtml(reasoning, recommenderName = '') {
    if (!reasoning) return '';

    const safeName =
      typeof recommenderName === 'string' ? recommenderName.trim() : '';
    const escapedReasoning = escapeHtml(reasoning).replace(/\n/g, '<br>');

    if (!safeName) {
      return escapedReasoning;
    }

    const escapedName = escapeHtml(safeName);

    return `<span class="font-semibold text-gray-200">${escapedName}:</span><br>${escapedReasoning}`;
  }

  function formatRecommendationDate(value, options) {
    if (!value) return '';
    return new Date(value).toLocaleDateString('en-US', options);
  }

  function getRecommendationAlbumData(rec) {
    const coverUrl = rec.album_id
      ? `/api/albums/${encodeURIComponent(rec.album_id)}/cover`
      : '';

    return {
      albumId: rec.album_id || '',
      albumName: rec.album || 'Unknown Album',
      artist: rec.artist || 'Unknown Artist',
      releaseDate: formatRecommendationDate(rec.release_date, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }),
      genre1: rec.genre_1 || '',
      genre1Display: rec.genre_1 || 'No genre',
      genre1Class: rec.genre_1 ? 'text-gray-400' : EMPTY_FIELD_CLASS,
      genre2: rec.genre_2 || '',
      genre2Display: rec.genre_2 || 'No genre',
      genre2Class: rec.genre_2 ? 'text-gray-400' : EMPTY_FIELD_CLASS,
      coverThumbUrl: coverUrl,
      coverImageUrl: coverUrl,
      availability: [],
    };
  }

  function getInUserListNames(rec) {
    return Array.isArray(rec.in_user_list_names)
      ? rec.in_user_list_names.filter(
          (name) => typeof name === 'string' && name.trim().length > 0
        )
      : [];
  }

  function renderInUserListsBadge(inUserListNames, { mobile = false } = {}) {
    if (inUserListNames.length === 0) return '';

    const className = mobile
      ? 'in-user-lists-badge-mobile'
      : 'in-user-lists-badge';
    const ariaLabel = formatInUserListsAriaLabel(inUserListNames);

    return `<div class="${className}"
      aria-label="${escapeHtmlAttr(ariaLabel)}"
      role="button"
      tabindex="0">
      <i class="fas fa-list" aria-hidden="true"></i>
    </div>`;
  }

  function clearReasoningTooltipTimeouts() {
    if (reasoningTooltipHideTimeout) {
      clearTimeout(reasoningTooltipHideTimeout);
      reasoningTooltipHideTimeout = null;
    }
    if (reasoningTooltipRemoveTimeout) {
      clearTimeout(reasoningTooltipRemoveTimeout);
      reasoningTooltipRemoveTimeout = null;
    }
  }

  function positionReasoningTooltip(trigger, tooltip) {
    const triggerRect = trigger.getBoundingClientRect();
    const tooltipWidth = 320;
    const gap = 8;

    let left = triggerRect.right + gap;
    let top = triggerRect.top;

    if (left + tooltipWidth > window.innerWidth - 16) {
      left = triggerRect.left - tooltipWidth - gap;
      if (left < 16) {
        left = Math.max(16, (window.innerWidth - tooltipWidth) / 2);
      }
    }

    const tooltipHeight = Math.min(400, tooltip.scrollHeight || 300);
    if (top + tooltipHeight > window.innerHeight - 16) {
      top = window.innerHeight - tooltipHeight - 16;
    }
    if (top < 16) {
      top = 16;
    }

    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }

  function hideReasoningTooltip(immediate = false) {
    if (!activeReasoningTooltip) return;

    clearReasoningTooltipTimeouts();
    activeReasoningTooltip.classList.remove('visible');

    const removeNow = () => {
      if (activeReasoningTooltip?.parentNode) {
        activeReasoningTooltip.parentNode.removeChild(activeReasoningTooltip);
      }
      activeReasoningTooltip = null;
      activeReasoningTrigger = null;
    };

    if (immediate) {
      removeNow();
      return;
    }

    reasoningTooltipRemoveTimeout = setTimeout(() => {
      removeNow();
      reasoningTooltipRemoveTimeout = null;
    }, 200);
  }

  function scheduleHideReasoningTooltip() {
    if (reasoningTooltipHideTimeout) {
      clearTimeout(reasoningTooltipHideTimeout);
    }

    reasoningTooltipHideTimeout = setTimeout(() => {
      hideReasoningTooltip();
      reasoningTooltipHideTimeout = null;
    }, REASONING_TOOLTIP_HIDE_DELAY);
  }

  function bindReasoningTooltipGlobalHandlers() {
    if (reasoningTooltipGlobalHandlersBound) {
      return;
    }

    document.addEventListener('click', (e) => {
      if (!activeReasoningTooltip || !activeReasoningTrigger) {
        return;
      }

      const target = e.target;
      if (
        activeReasoningTooltip.contains(target) ||
        activeReasoningTrigger.contains(target)
      ) {
        return;
      }

      hideReasoningTooltip(true);
    });

    window.addEventListener('resize', () => {
      hideReasoningTooltip(true);
    });

    document.addEventListener(
      'scroll',
      () => {
        hideReasoningTooltip(true);
      },
      true
    );

    reasoningTooltipGlobalHandlersBound = true;
  }

  function showRecommendationDetailTooltip(
    trigger,
    { headerText, contentHtml, iconClass = 'fas fa-thumbs-up', iconColor = '' }
  ) {
    bindReasoningTooltipGlobalHandlers();

    if (!contentHtml) return;

    clearReasoningTooltipTimeouts();

    if (
      activeReasoningTooltip &&
      activeReasoningTrigger === trigger &&
      activeReasoningTooltip.parentNode
    ) {
      activeReasoningTooltip.classList.add('visible');
      positionReasoningTooltip(trigger, activeReasoningTooltip);
      return;
    }

    if (activeReasoningTooltip && activeReasoningTrigger !== trigger) {
      hideReasoningTooltip(true);
    }

    const tooltip = document.createElement('div');
    tooltip.className = 'summary-tooltip recommendation-tooltip';
    const iconStyle = iconColor ? ` style="color: ${iconColor};"` : '';
    tooltip.innerHTML = `
      <div class="summary-tooltip-header">
        <i class="${iconClass}"${iconStyle}></i>
        <span>${escapeHtml(headerText)}</span>
      </div>
      <div class="summary-tooltip-content">${contentHtml}</div>
    `;

    tooltip.addEventListener('mouseenter', () => {
      if (reasoningTooltipHideTimeout) {
        clearTimeout(reasoningTooltipHideTimeout);
        reasoningTooltipHideTimeout = null;
      }
    });
    tooltip.addEventListener('mouseleave', () => {
      scheduleHideReasoningTooltip();
    });

    document.body.appendChild(tooltip);
    activeReasoningTooltip = tooltip;
    activeReasoningTrigger = trigger;

    positionReasoningTooltip(trigger, tooltip);

    requestAnimationFrame(() => {
      tooltip.classList.add('visible');
    });
  }

  function showReasoningTooltip(trigger, rec) {
    const reasoning = rec?.reasoning?.trim();
    if (!reasoning) return;

    showRecommendationDetailTooltip(trigger, {
      headerText: `${rec.album} - ${rec.artist}`,
      contentHtml: formatReasoningHtml(reasoning, rec.recommended_by),
      iconClass: 'fas fa-thumbs-up',
    });
  }

  function toggleReasoningTooltip(trigger, rec) {
    if (
      activeReasoningTooltip &&
      activeReasoningTrigger === trigger &&
      activeReasoningTooltip.parentNode
    ) {
      hideReasoningTooltip();
      return;
    }

    showReasoningTooltip(trigger, rec);
  }

  function showInUserListsTooltip(trigger, rec, listNames) {
    const tooltipHtml = formatInUserListsTooltipBase(listNames, escapeHtml);
    if (!tooltipHtml) return;

    showRecommendationDetailTooltip(trigger, {
      headerText: `${rec.album} - ${rec.artist}`,
      contentHtml: tooltipHtml,
      iconClass: 'fas fa-list',
      iconColor: 'var(--palette-green-400)',
    });
  }

  function toggleInUserListsTooltip(trigger, rec, listNames) {
    if (
      activeReasoningTooltip &&
      activeReasoningTrigger === trigger &&
      activeReasoningTooltip.parentNode
    ) {
      hideReasoningTooltip();
      return;
    }

    showInUserListsTooltip(trigger, rec, listNames);
  }

  function clearRecommendationAddListsHideTimeout() {
    if (recommendationAddListsHideTimeout) {
      clearTimeout(recommendationAddListsHideTimeout);
      recommendationAddListsHideTimeout = null;
    }
  }

  function hideRecommendationPlaySubmenu() {
    document.getElementById('playAlbumSubmenu')?.classList.add('hidden');
    document
      .getElementById('playRecommendationOption')
      ?.classList.remove('bg-gray-700', 'text-white');
  }

  function hideRecommendationAddSubmenus() {
    clearRecommendationAddListsHideTimeout();

    document
      .getElementById('recommendationAddSubmenu')
      ?.classList.add('hidden');
    document
      .getElementById('recommendationAddListsSubmenu')
      ?.classList.add('hidden');
    document
      .getElementById('addToListOption')
      ?.classList.remove('bg-gray-700', 'text-white');

    const yearMenu = document.getElementById('recommendationAddSubmenu');
    if (currentRecommendationAddHighlightedYear && yearMenu) {
      yearMenu
        .querySelector(
          `[data-add-year="${currentRecommendationAddHighlightedYear}"]`
        )
        ?.classList.remove('bg-gray-700', 'text-white');
    }

    currentRecommendationAddHighlightedYear = null;
  }

  function hideRecommendationSubmenus() {
    hideRecommendationPlaySubmenu();
    hideRecommendationAddSubmenus();
  }

  function initializeRecommendationSubmenuController(contextMenu) {
    if (!contextMenu || typeof makeContextSubmenuController !== 'function') {
      return;
    }

    recommendationSubmenuController?.destroy();

    recommendationSubmenuController = makeContextSubmenuController({
      contextMenuId: contextMenu,
      branches: [
        {
          triggerId: 'playRecommendationOption',
          submenuIds: ['playAlbumSubmenu'],
          onShow: () => {
            hideRecommendationAddSubmenus();

            if (!currentRecommendationContext) return;
            const { rec } = currentRecommendationContext;

            if (typeof showPlayAlbumSubmenuForAlbum !== 'function') {
              playRecommendationAlbum(rec, playAlbumByMetadata, showToast);
              return;
            }

            showPlayAlbumSubmenuForAlbum(
              {
                artist: rec.artist,
                album: rec.album,
                album_id: rec.album_id,
                release_date: rec.release_date,
              },
              {
                playOptionId: 'playRecommendationOption',
                contextMenuId: 'recommendationContextMenu',
              }
            );
          },
          onHide: hideRecommendationPlaySubmenu,
        },
        {
          triggerId: 'addToListOption',
          submenuIds: [
            'recommendationAddSubmenu',
            'recommendationAddListsSubmenu',
          ],
          relatedMenuIds: [
            'recommendationAddSubmenu',
            'recommendationAddListsSubmenu',
          ],
          onShow: () => {
            hideRecommendationPlaySubmenu();
            showRecommendationAddSubmenu();
          },
          onHide: hideRecommendationAddSubmenus,
        },
      ],
    });

    recommendationSubmenuController.initialize();
  }

  // ============ RECOMMEND ALBUM ============

  /**
   * Recommend an album for a given year.
   * Shows reasoning modal, then POSTs recommendation.
   * @param {Object} album - Album object with artist, album, etc.
   * @param {number} year - Year to recommend for
   */
  async function recommendAlbum(album, year) {
    const reasoning = await showReasoningModal(album, year);
    if (!reasoning) return; // User cancelled

    try {
      const response = await apiCall(`/api/recommendations/${year}`, {
        method: 'POST',
        body: JSON.stringify({ album, reasoning }),
      });

      if (response.error) {
        showToast(response.error, 'info');
      } else {
        showToast(`Recommended "${album.album}" by ${album.artist}`, 'success');
        // Refresh sidebar to show/update recommendations button for this year
        if (refreshRecommendationYears) refreshRecommendationYears();
      }
    } catch (err) {
      if (err.status === 409) {
        showToast(err.error || 'This album was already recommended', 'info');
      } else if (err.status === 403) {
        showToast('Recommendations are locked for this year', 'error');
      } else {
        showToast('Error adding recommendation', 'error');
      }
    }
  }

  // ============ GROUP LISTS ============

  /**
   * Group user's lists by year for the "Add to List" submenu.
   * Unlike move-to-list, does NOT exclude the current list.
   */
  function groupUserListsForAdd() {
    return groupListsByYear(getLists());
  }

  function applyTargetLock(button, listId) {
    const meta = getLists()[listId];
    setYearLockDisabled(button, isListLockedSync(meta?.year, meta?.isMain));
  }

  // ============ SELECT / DISPLAY RECOMMENDATIONS ============

  /**
   * Select and display recommendations for a year.
   * Entry point called from sidebar and navigation.
   * @param {number} year - The year to show recommendations for
   */
  async function selectRecommendations(year) {
    const generation = ++requestGeneration;
    try {
      hideReasoningTooltip(true);

      const previousListId = getCurrentListId();

      setCurrentListId('');
      setCurrentRecommendationsYear(year);

      const rtSync = getRealtimeSyncModuleInstance();
      if (rtSync && previousListId) {
        rtSync.unsubscribeFromList(previousListId);
      }

      // === IMMEDIATE UI UPDATES ===
      updateListNavActiveState('', year);
      updateHeaderTitle(`${year} Recommendations`);

      // Albums are recommended from their menu in a list, not from here.
      const fab = document.getElementById('addAlbumFAB');
      if (fab) {
        fab.style.display = 'none';
        delete fab.dataset.hiddenByMenu;
      }

      const container = document.getElementById('albumContainer');
      if (container) {
        showLoadingSpinner(container);
      }

      // === FETCH AND RENDER DATA ===
      try {
        const response = await apiCall(`/api/recommendations/${year}`);

        if (
          generation === requestGeneration &&
          getCurrentRecommendationsYear() === year
        ) {
          displayRecommendations(
            response.recommendations,
            year,
            response.locked
          );
          // Refresh sidebar to reflect any add/remove changes
          if (refreshRecommendationYears) refreshRecommendationYears();
        }
      } catch (err) {
        if (
          generation !== requestGeneration ||
          getCurrentRecommendationsYear() !== year
        )
          return;
        console.warn('Failed to fetch recommendations:', err);
        showToast('Error loading recommendations', 'error');
      }
    } catch (_error) {
      showToast('Error loading recommendations', 'error');
    }
  }

  // ============ MOBILE CARD CREATION ============

  /**
   * Create a mobile recommendation card element.
   * @param {Object} rec - Recommendation object
   * @param {number} year - Year
   * @param {boolean} locked - Whether recommendations are locked
   * @param {number} index - Index in recommendations array
   * @returns {HTMLElement} Card wrapper element
   */
  function createRecommendationCard(rec, year, locked, index) {
    const cardWrapper = document.createElement('div');
    cardWrapper.className = 'album-card-wrapper h-[130px]';

    const card = document.createElement('div');
    card.className = 'album-card album-row relative h-[130px] bg-gray-900';
    card.dataset.albumId = rec.album_id;
    card.dataset.recIndex = index;

    const albumData = getRecommendationAlbumData(rec);
    const formattedDate = formatRecommendationDate(rec.created_at, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });

    const hasReasoning = rec.reasoning && rec.reasoning.trim().length > 0;
    const inUserListsBadgeHtml = renderInUserListsBadge(
      getInUserListNames(rec),
      { mobile: true }
    );

    card.innerHTML = `
      <div class="flex items-stretch h-full">
        
        <!-- COVER SECTION -->
        ${renderMobileCoverSection(albumData, index, {
          coverClass:
            'mobile-album-cover relative w-20 h-20 flex items-center justify-center bg-gray-800 rounded-lg',
          dateClass: 'text-xs whitespace-nowrap text-faint',
          dateText: formattedDate,
          dateWrapperClass: 'flex-1 flex items-center mt-1',
          imageClassName:
            'album-cover-blur w-[75px] h-[75px] rounded-lg object-cover',
          includeAvailability: false,
          loadMode: 'lazy',
          placeholderHtml:
            '<div class="w-[75px] h-[75px] rounded-lg bg-gray-800 flex items-center justify-center"><i class="fas fa-compact-disc text-xl text-ornament"></i></div>',
          wrapperClass:
            'shrink-0 w-[88px] flex flex-col items-center pt-2 pl-1',
        })}
        
        <!-- INFO SECTION -->
        <div class="flex-1 min-w-0 py-1 pl-2 pr-1 flex flex-col justify-between h-[122px]">
          ${renderMobileTitleRow(albumData, {
            iconClass: 'fas fa-compact-disc fa-xs mr-2 shrink-0',
            titleClass:
              'font-semibold text-gray-200 text-sm leading-tight flex items-center min-w-0 w-full',
            titleSpanClass: 'truncate flex-1 min-w-0',
            titleStyle: '',
            wrapperClass: 'flex items-center min-w-0',
          })}
          ${renderMobileArtistRow(albumData, {
            iconClass: 'fas fa-user fa-xs mr-2 shrink-0',
            spanClass: 'truncate flex-1 min-w-0',
            textClass:
              'text-[13px] text-faint flex items-center min-w-0 w-full',
            wrapperClass: 'flex items-center min-w-0',
          })}
          ${renderMobileGenreRow(albumData, {
            emptyHtml: `<span class="${EMPTY_FIELD_CLASS}">No genre</span>`,
            emptyText: 'No genre',
            iconClass: 'fas fa-tag fa-xs mr-2 shrink-0',
            separator: ', ',
            textClass:
              'text-[13px] text-gray-400 flex items-center min-w-0 w-full',
            valueSpanClass: 'truncate flex-1 min-w-0',
            wrapperClass: 'flex items-center min-w-0',
          })}
          <div class="flex items-center min-w-0">
            <span class="text-[13px] text-blue-400 flex items-center min-w-0 w-full">
              <i class="fas fa-thumbs-up fa-xs mr-2 shrink-0"></i>
              <span class="truncate flex-1 min-w-0" title="${escapeHtml(rec.recommended_by)}">${escapeHtml(rec.recommended_by)}</span>
            </span>
          </div>
          ${
            hasReasoning
              ? `<div class="flex items-center">
              <button class="view-reasoning-mobile-btn text-[13px] text-purple-400 hover:text-purple-300 active:opacity-70 flex items-center gap-1 no-drag">
                <i class="fas fa-comment-alt fa-xs"></i>
                <span>Reason for recommendation</span>
              </button>
            </div>`
              : `<div class="flex items-center">
              <span class="text-[13px] text-faint italic">
                <i class="fas fa-comment-alt fa-xs mr-1"></i>No reason provided
              </span>
            </div>`
          }
          <div class="flex-1"></div>
        </div>
        
        <!-- INDICATOR RAIL: same bare-icon slot as the list card's rail -->
        <div data-mobile-album-badges class="rec-mcard-rail">${inUserListsBadgeHtml}</div>

        <!-- MENU SECTION -->
        <div class="shrink-0 w-[25px] border-l border-gray-800/50" style="display: flex; align-items: center; justify-content: center;">
          <button data-rec-menu-btn aria-label="Recommendation actions" class="no-drag text-gray-400 active:text-gray-200" style="display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; transform: translateX(7px);">
            <i class="fas fa-ellipsis-v fa-fw" aria-hidden="true"></i>
          </button>
        </div>
        
      </div>
    `;
    initializeRecommendationCovers(card);

    cardWrapper.appendChild(card);
    attachRecommendationCardHandlers(card, rec, year, locked);
    return cardWrapper;
  }

  /**
   * Attach event handlers to mobile recommendation card.
   */
  function attachRecommendationCardHandlers(card, rec, year, locked) {
    const inUserListNames = Array.isArray(rec.in_user_list_names)
      ? rec.in_user_list_names.filter(
          (name) => typeof name === 'string' && name.trim().length > 0
        )
      : [];

    const inUserListsBadge = card.querySelector('.in-user-lists-badge-mobile');
    if (inUserListsBadge && inUserListNames.length > 0) {
      inUserListsBadge.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleInUserListsTooltip(inUserListsBadge, rec, inUserListNames);
      });

      inUserListsBadge.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        e.stopPropagation();
        toggleInUserListsTooltip(inUserListsBadge, rec, inUserListNames);
      });
    }

    const viewReasoningBtn = card.querySelector('.view-reasoning-mobile-btn');
    if (viewReasoningBtn) {
      viewReasoningBtn.addEventListener(
        'touchstart',
        (e) => {
          e.stopPropagation();
        },
        { passive: true }
      );
      viewReasoningBtn.addEventListener(
        'touchend',
        (e) => {
          e.stopPropagation();
        },
        { passive: true }
      );
      viewReasoningBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        showViewReasoningModal(rec);
      });
    }

    const menuBtn = card.querySelector('[data-rec-menu-btn]');
    if (menuBtn) {
      menuBtn.addEventListener(
        'touchstart',
        (e) => {
          e.stopPropagation();
        },
        { passive: true }
      );
      menuBtn.addEventListener(
        'touchend',
        (e) => {
          e.stopPropagation();
        },
        { passive: true }
      );
      menuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        showMobileRecommendationMenu(rec, year, locked);
      });
    }
  }

  // ============ MOBILE MENU ============

  /**
   * Show mobile bottom sheet menu for recommendation actions.
   */
  function showMobileRecommendationMenu(rec, year, locked) {
    const isOwner = getCurrentUser()?._id === rec.recommender_id;
    const isAdmin = getCurrentUser()?.role === 'admin';
    const hasAnyService =
      getCurrentUser()?.spotifyAuth || getCurrentUser()?.tidalAuth;
    const hasReasoning = rec.reasoning && rec.reasoning.trim().length > 0;

    const contentHtml = `
          <h3 class="font-semibold text-white mb-1 truncate">${escapeHtml(rec.album)}</h3>
          <p class="text-sm text-gray-400 mb-4 truncate">${escapeHtml(rec.artist)}</p>
          
          ${
            hasAnyService
              ? `
          <button data-action="play"
                  class="w-full text-left py-3 px-4 hover:bg-gray-800 rounded-sm">
            <i class="fas fa-play mr-3 text-green-400"></i>Play Album
          </button>
          `
              : ''
          }
          
          ${
            hasReasoning
              ? `
          <button data-action="view-reasoning"
                  class="w-full text-left py-3 px-4 hover:bg-gray-800 rounded-sm">
            <i class="fas fa-comment-alt mr-3 text-purple-400"></i>Reason for recommendation
          </button>
          `
              : ''
          }
          
          ${
            isOwner && !locked
              ? `
          <button data-action="edit-reasoning"
                  class="w-full text-left py-3 px-4 hover:bg-gray-800 rounded-sm">
            <i class="fas fa-edit mr-3 text-blue-400"></i>${hasReasoning ? 'Edit' : 'Add'} Reason
          </button>
          `
              : ''
          }
          
          <button data-action="add-to-list"
                  class="w-full text-left py-3 px-4 hover:bg-gray-800 rounded-sm">
            <i class="fas fa-plus mr-3 text-gray-400"></i>Add to List...
          </button>
          
          ${
            (isOwner || isAdmin) && !locked
              ? `
          <div class="border-t border-gray-700 my-2"></div>
          <button data-action="remove"
                  class="w-full text-left py-3 px-4 hover:bg-gray-800 rounded-sm text-danger">
            <i class="fas fa-trash mr-3"></i>Remove Recommendation
          </button>
          `
              : ''
          }
          
          <button data-action="cancel"
                  class="w-full text-center py-3 px-4 mt-2 bg-gray-800 rounded-sm">
            Cancel
          </button>`;

    const { sheet, close } = createActionSheet({
      contentHtml,
      checkCurrentList: false,
    });

    const playBtn = sheet.querySelector('[data-action="play"]');
    const viewReasoningBtn = sheet.querySelector(
      '[data-action="view-reasoning"]'
    );
    const editReasoningBtn = sheet.querySelector(
      '[data-action="edit-reasoning"]'
    );
    const addToListBtn = sheet.querySelector('[data-action="add-to-list"]');
    const removeBtn = sheet.querySelector('[data-action="remove"]');

    if (playBtn) {
      playBtn.addEventListener('click', (e) => {
        e.preventDefault();
        close();
        playRecommendationAlbum(rec, playAlbumByMetadata, showToast);
      });
    }

    if (viewReasoningBtn) {
      viewReasoningBtn.addEventListener('click', (e) => {
        e.preventDefault();
        close();
        showViewReasoningModal(rec);
      });
    }

    if (editReasoningBtn) {
      editReasoningBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        close();
        await editRecommendationReasoning(
          rec,
          year,
          apiCall,
          showReasoningModal,
          showToast,
          selectRecommendations
        );
      });
    }

    if (addToListBtn) {
      addToListBtn.addEventListener('click', (e) => {
        e.preventDefault();
        close();
        showMobileAddRecommendationToListSheet(rec, year);
      });
    }

    if (removeBtn) {
      removeBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        close();
        await removeRecommendation(
          rec,
          year,
          apiCall,
          showConfirmation,
          showToast,
          selectRecommendations
        );
      });
    }
  }

  // ============ MOBILE ADD-TO-LIST SHEET ============

  /**
   * Show mobile sheet to select list for adding recommendation.
   */
  async function showMobileAddRecommendationToListSheet(rec, year) {
    await getLockedYears();
    const {
      listsByYear: lby,
      sortedYears,
      listsWithoutYear,
    } = groupListsByYear(getLists(), {
      includeWithoutYear: true,
      includeNames: true,
    });

    const hasAnyLists = sortedYears.length > 0 || listsWithoutYear.length > 0;

    let contentHtml;
    let panelClasses = '';

    if (!hasAnyLists) {
      contentHtml = `
            <h3 class="font-semibold text-white mb-1">Add to List</h3>
            <p class="text-sm text-gray-400 mb-4">${escapeHtml(rec.album)} by ${escapeHtml(rec.artist)}</p>
            
            <div class="py-8 text-center text-faint">
              No lists available
            </div>
            
            <button data-action="cancel"
                    class="w-full text-center py-3 px-4 mt-2 bg-gray-800 rounded-sm">
              Cancel
            </button>`;
    } else {
      panelClasses = 'max-h-[80vh] overflow-y-auto';

      const yearSections = sortedYears
        .map(
          (yr, idx) => `
          <div class="year-section" data-year="${yr}">
            <button data-action="toggle-year" data-year="${yr}"
                    class="w-full flex items-center justify-between py-3 px-4 hover:bg-gray-800 rounded-sm">
              <span class="font-medium text-white">${yr}</span>
              <div class="flex items-center gap-2">
                <span class="text-xs text-faint">${lby[yr].length} list${lby[yr].length !== 1 ? 's' : ''}</span>
                <i class="fas fa-chevron-down text-ornament text-xs transition-transform duration-200" data-year-chevron="${yr}"></i>
              </div>
            </button>
            <div data-year-lists="${yr}" class="${idx === 0 ? '' : 'hidden'} overflow-hidden transition-all duration-200 ease-out" style="${idx === 0 ? '' : 'max-height: 0;'}">
              <div class="ml-4 border-l-2 border-gray-700 pl-2">
                ${lby[yr]
                  .map(
                    (list) => `
                  <button data-target-list="${list.id}"
                          class="w-full text-left py-2.5 px-3 hover:bg-gray-800 rounded-sm text-gray-300">
                    ${escapeHtml(list.name)}
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>
          </div>
        `
        )
        .join('');

      const otherSection =
        listsWithoutYear.length > 0
          ? `
          <div class="year-section" data-year="other">
            <button data-action="toggle-year" data-year="other"
                    class="w-full flex items-center justify-between py-3 px-4 hover:bg-gray-800 rounded-sm">
              <span class="font-medium text-white">Other</span>
              <div class="flex items-center gap-2">
                <span class="text-xs text-faint">${listsWithoutYear.length} list${listsWithoutYear.length !== 1 ? 's' : ''}</span>
                <i class="fas fa-chevron-down text-ornament text-xs transition-transform duration-200" data-year-chevron="other"></i>
              </div>
            </button>
            <div data-year-lists="other" class="hidden overflow-hidden transition-all duration-200 ease-out" style="max-height: 0;">
              <div class="ml-4 border-l-2 border-gray-700 pl-2">
                ${listsWithoutYear
                  .map(
                    (list) => `
                  <button data-target-list="${list.id}"
                          class="w-full text-left py-2.5 px-3 hover:bg-gray-800 rounded-sm text-gray-300">
                    ${escapeHtml(list.name)}
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>
          </div>
        `
          : '';

      contentHtml = `
            <h3 class="font-semibold text-white mb-1">Add to List</h3>
            <p class="text-sm text-gray-400 mb-4 truncate">${escapeHtml(rec.album)} by ${escapeHtml(rec.artist)}</p>
            
            ${yearSections}
            ${otherSection}
            
            <button data-action="cancel"
                    class="w-full text-center py-3 px-4 mt-2 bg-gray-800 rounded-sm">
              Cancel
            </button>`;
    }

    const { sheet, close } = createActionSheet({
      contentHtml,
      panelClasses,
      hideFAB: false,
      restoreFAB: false,
    });

    const expandedYears = new Set();
    if (sortedYears.length > 0) {
      expandedYears.add(sortedYears[0]);
      const firstChevron = sheet.querySelector(
        `[data-year-chevron="${sortedYears[0]}"]`
      );
      if (firstChevron) {
        firstChevron.style.transform = 'rotate(180deg)';
      }
    }

    sheet.querySelectorAll('[data-action="toggle-year"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const yr = btn.dataset.year;
        const listContainer = sheet.querySelector(`[data-year-lists="${yr}"]`);
        const chevron = sheet.querySelector(`[data-year-chevron="${yr}"]`);

        if (!listContainer) return;

        const isExpanded = expandedYears.has(yr);

        if (isExpanded) {
          listContainer.style.maxHeight = '0';
          if (chevron) chevron.style.transform = 'rotate(0deg)';
          setTimeout(() => {
            listContainer.classList.add('hidden');
          }, 200);
          expandedYears.delete(yr);
        } else {
          listContainer.classList.remove('hidden');
          void listContainer.offsetHeight;
          listContainer.style.maxHeight = listContainer.scrollHeight + 'px';
          if (chevron) chevron.style.transform = 'rotate(180deg)';
          expandedYears.add(yr);
        }
      });
    });

    sheet.querySelectorAll('[data-target-list]').forEach((btn) => {
      applyTargetLock(btn, btn.dataset.targetList);
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const targetList = btn.dataset.targetList;
        close();

        try {
          await addRecommendationToListMobile(rec, targetList, year);
        } catch (err) {
          console.error('Error adding recommendation to list:', err);
        }
      });
    });
  }

  /**
   * Add recommendation album to a user's list (mobile version).
   */
  async function addRecommendationToListMobile(rec, targetListId, year) {
    currentRecommendationContext = { rec, year };
    await addRecommendationToList(targetListId);
    currentRecommendationContext = null;
  }

  // ============ DISPLAY RECOMMENDATIONS ============

  /**
   * Display recommendations in the album container.
   * Responsive: mobile cards or desktop table.
   */
  function displayRecommendations(recommendations, year, locked) {
    visibleRecommendations = { recommendations, year, locked };
    const container = document.getElementById('albumContainer');
    if (!container) return;

    const isMobile = isMobileViewport();

    container.innerHTML = '';

    if (locked) {
      const banner = document.createElement('div');
      banner.className =
        'bg-yellow-900/50 border border-yellow-700 text-yellow-200 px-4 py-3 rounded-lg mb-4 flex items-center gap-2';
      banner.innerHTML = `
        <i class="fas fa-lock"></i>
        <span>Recommendations for ${year} are locked. No new albums can be added.</span>
      `;
      container.appendChild(banner);
    }

    if (isMobile) {
      const cardContainer = document.createElement('div');
      cardContainer.className = 'mobile-album-list';

      if (recommendations.length === 0) {
        const emptyDiv = document.createElement('div');
        emptyDiv.className = 'text-center text-faint mt-20 px-4';
        emptyDiv.innerHTML = `
          <i class="fas fa-thumbs-up text-4xl mb-4 block opacity-50"></i>
          <p class="text-xl mb-2">No recommendations yet for ${year}</p>
          <p class="text-sm">Recommend albums from their menu in your lists</p>
        `;
        container.appendChild(emptyDiv);
      } else {
        recommendations.forEach((rec, index) => {
          const card = createRecommendationCard(rec, year, locked, index);
          cardContainer.appendChild(card);
        });
        container.appendChild(cardContainer);
      }
    } else {
      // Gothic Precision: the list head, without an add button (albums are
      // recommended from their menu in a list).
      if (isGothicUi(document)) {
        container.prepend(
          createGothicListHead({
            doc: document,
            meta: {
              name: 'Recommendations',
              year,
              count: recommendations.length,
              canMenu: false,
              canAdd: false,
            },
          })
        );
      }

      // Desktop: Grid layout with header (matching regular list structure)
      const header = document.createElement('div');
      header.className =
        'album-header recommendations-header recommendations-grid gap-4 py-2 text-[0.8125rem] font-medium text-gray-200 border-b border-gray-800 sticky top-0 z-10 shrink-0';
      header.style.alignItems = 'center';
      header.innerHTML = `
        <div class="cover-cell"></div>
        <div class="album-cell">Album</div>
        <div class="artist-cell">Artist</div>
        <div class="genre-1-cell">Genre 1</div>
        <div class="genre-2-cell">Genre 2</div>
        <div class="recommended-by-cell">Recommended By</div>
        <div class="date-added-cell">Date Recommended</div>
      `;

      const rowsContainer = document.createElement('div');
      rowsContainer.className =
        'album-rows-container recommendations-rows-container relative flex-1';

      if (recommendations.length === 0) {
        const emptyDiv = document.createElement('div');
        emptyDiv.className = 'py-12 text-center text-faint';
        emptyDiv.innerHTML = `
          <i class="fas fa-thumbs-up text-4xl mb-4 block opacity-50"></i>
          <p>No recommendations yet for ${year}</p>
          <p class="text-sm mt-2">Recommend albums from their menu in your lists</p>
        `;
        rowsContainer.appendChild(emptyDiv);
      } else {
        recommendations.forEach((rec, index) => {
          const row = document.createElement('div');
          row.className =
            'album-row recommendations-grid gap-4 py-2 cursor-pointer';
          row.dataset.albumId = rec.album_id;

          const albumData = getRecommendationAlbumData(rec);
          const formattedDate = formatRecommendationDate(rec.created_at, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          });

          const inUserListNames = getInUserListNames(rec);
          const inUserListsBadgeHtml = renderInUserListsBadge(inUserListNames);

          row.innerHTML = `
            ${renderDesktopCoverCell(albumData, index, {
              cellClass: 'cover-cell flex items-center justify-center',
              loadMode: 'lazy',
            })}
            ${renderDesktopAlbumCell(albumData, {
              badgesHtml: inUserListsBadgeHtml,
              cellClass: 'album-cell flex flex-col justify-center min-w-0',
              includeAvailability: false,
              includeTitle: true,
            })}
            ${renderDesktopArtistCell(albumData, {
              cellClass: 'artist-cell flex items-center min-w-0',
              includeTitle: true,
              interactive: false,
              textClass: 'text-gray-300',
            })}
            ${renderDesktopGenreCell(albumData, 1, {
              cellClass: 'genre-1-cell flex items-center min-w-0',
              emptyText: 'No genre',
              emptyTextClass: EMPTY_FIELD_CLASS,
              includeTitle: true,
              interactive: false,
              textClass: 'text-gray-400',
            })}
            ${renderDesktopGenreCell(albumData, 2, {
              cellClass: 'genre-2-cell flex items-center min-w-0',
              emptyText: 'No genre',
              emptyTextClass: EMPTY_FIELD_CLASS,
              includeTitle: true,
              interactive: false,
              textClass: 'text-gray-400',
            })}
            <div class="recommended-by-cell flex items-center min-w-0">
              <span class="album-cell-text text-blue-400 truncate flex-1 min-w-0" title="${escapeHtml(rec.recommended_by)}">${escapeHtml(rec.recommended_by)}</span>
              <span class="ml-1 shrink-0">
                <button class="view-reasoning-btn text-faint hover:text-blue-400 p-1 transition-colors shrink-0" 
                        aria-label="View reasoning"
                        data-rec-index="${index}">
                  <i class="fas fa-comment-alt text-xs"></i>
                </button>
              </span>
            </div>
            <div class="date-added-cell flex items-center min-w-0">
              <span class="album-cell-text text-faint truncate" title="${formattedDate}">${formattedDate}</span>
            </div>
          `;
          initializeRecommendationCovers(row);

          row.addEventListener('click', (e) => {
            if (e.target.closest('.view-reasoning-btn')) return;
          });

          row.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            showRecommendationContextMenu(e, rec, year);
          });

          const viewReasoningBtn = row.querySelector('.view-reasoning-btn');
          if (viewReasoningBtn) {
            viewReasoningBtn.addEventListener('mouseenter', () => {
              showReasoningTooltip(viewReasoningBtn, rec);
            });
            viewReasoningBtn.addEventListener('mouseleave', () => {
              if (activeReasoningTrigger === viewReasoningBtn) {
                scheduleHideReasoningTooltip();
              }
            });
            viewReasoningBtn.addEventListener('click', (e) => {
              e.preventDefault();
              e.stopPropagation();
              toggleReasoningTooltip(viewReasoningBtn, rec);
            });
          }

          const inUserListsBadge = row.querySelector('.in-user-lists-badge');
          if (inUserListsBadge && inUserListNames.length > 0) {
            inUserListsBadge.addEventListener('mouseenter', () => {
              showInUserListsTooltip(inUserListsBadge, rec, inUserListNames);
            });
            inUserListsBadge.addEventListener('mouseleave', () => {
              if (activeReasoningTrigger === inUserListsBadge) {
                scheduleHideReasoningTooltip();
              }
            });
            inUserListsBadge.addEventListener('click', (e) => {
              e.preventDefault();
              e.stopPropagation();
              toggleInUserListsTooltip(inUserListsBadge, rec, inUserListNames);
            });
            inUserListsBadge.addEventListener('keydown', (e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              e.stopPropagation();
              toggleInUserListsTooltip(inUserListsBadge, rec, inUserListNames);
            });
          }

          rowsContainer.appendChild(row);
        });
      }

      container.appendChild(header);
      container.appendChild(rowsContainer);
    }
  }

  // ============ DESKTOP CONTEXT MENU ============

  /**
   * Show context menu for a recommendation album (desktop right-click).
   */
  function showRecommendationContextMenu(e, rec, year) {
    hideReasoningTooltip(true);

    hideAllContextMenus();
    if (recommendationSubmenuController) {
      recommendationSubmenuController.hideAll();
    } else {
      hideRecommendationSubmenus();
    }

    currentRecommendationContext = { rec, year };

    const contextMenu = document.getElementById('recommendationContextMenu');
    if (!contextMenu) return;

    const isOwner = getCurrentUser()?._id === rec.recommender_id;
    const ownerDivider = contextMenu.querySelector(
      '.recommendation-owner-divider'
    );
    const editReasoningOption = document.getElementById('editReasoningOption');

    if (ownerDivider) ownerDivider.classList.toggle('hidden', !isOwner);
    if (editReasoningOption)
      editReasoningOption.classList.toggle('hidden', !isOwner);

    const isAdmin = getCurrentUser()?.role === 'admin';
    const adminDivider = contextMenu.querySelector(
      '.recommendation-admin-divider'
    );
    const removeOption = document.getElementById('removeRecommendationOption');

    if (adminDivider) adminDivider.classList.toggle('hidden', !isAdmin);
    if (removeOption) removeOption.classList.toggle('hidden', !isAdmin);

    positionContextMenu(contextMenu, e.clientX, e.clientY);
  }

  /**
   * Initialize recommendation context menu event handlers.
   * Called once during DOMContentLoaded.
   */
  function initializeRecommendationContextMenu() {
    const contextMenu = document.getElementById('recommendationContextMenu');
    const removeOption = document.getElementById('removeRecommendationOption');

    if (!contextMenu) return;

    initializeRecommendationSubmenuController(contextMenu);

    if (removeOption) {
      removeOption.onclick = async () => {
        contextMenu.classList.add('hidden');

        if (!currentRecommendationContext) return;
        const { rec, year } = currentRecommendationContext;

        await removeRecommendation(
          rec,
          year,
          apiCall,
          showConfirmation,
          showToast,
          selectRecommendations
        );

        currentRecommendationContext = null;
      };
    }

    const editReasoningOption = document.getElementById('editReasoningOption');
    if (editReasoningOption) {
      editReasoningOption.onclick = async () => {
        contextMenu.classList.add('hidden');

        if (!currentRecommendationContext) return;
        const { rec, year } = currentRecommendationContext;

        await editRecommendationReasoning(
          rec,
          year,
          apiCall,
          showReasoningModal,
          showToast,
          selectRecommendations
        );

        currentRecommendationContext = null;
      };
    }
  }

  // ============ DESKTOP ADD-TO-LIST SUBMENUS ============

  /**
   * Show the add-to-list submenu with years.
   */
  async function showRecommendationAddSubmenu() {
    await getLockedYears();
    const submenu = document.getElementById('recommendationAddSubmenu');
    const listsSubmenu = document.getElementById(
      'recommendationAddListsSubmenu'
    );
    const addToListOption = document.getElementById('addToListOption');
    const contextMenu = document.getElementById('recommendationContextMenu');

    if (!submenu || !addToListOption || !contextMenu) return;

    if (listsSubmenu) {
      listsSubmenu.classList.add('hidden');
    }

    currentRecommendationAddHighlightedYear = null;

    addToListOption.classList.add('bg-gray-700', 'text-white');

    const { listsByYear: lby, sortedYears } = groupUserListsForAdd();

    if (sortedYears.length === 0) {
      submenu.innerHTML =
        '<div class="px-4 py-2 text-sm text-faint">No lists available</div>';
    } else {
      submenu.innerHTML = sortedYears
        .map(
          (year) => `
          <button class="flex items-center justify-between w-full text-left px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-white transition-colors whitespace-nowrap" data-add-year="${year}">
            <span>${year}</span>
            <i class="fas fa-chevron-right text-xs ml-3 text-ornament"></i>
          </button>
        `
        )
        .join('');

      submenu.querySelectorAll('[data-add-year]').forEach((btn) => {
        btn.addEventListener('mouseenter', () => {
          if (recommendationAddListsHideTimeout) {
            clearTimeout(recommendationAddListsHideTimeout);
            recommendationAddListsHideTimeout = null;
          }
          const year = btn.dataset.addYear;
          showRecommendationAddListsSubmenu(year, btn, lby);
        });

        btn.addEventListener('mouseleave', (e) => {
          const listsMenu = document.getElementById(
            'recommendationAddListsSubmenu'
          );
          const toListsSubmenu =
            listsMenu &&
            (e.relatedTarget === listsMenu ||
              listsMenu.contains(e.relatedTarget));

          if (!toListsSubmenu) {
            recommendationAddListsHideTimeout = setTimeout(() => {
              if (listsMenu) listsMenu.classList.add('hidden');
              btn.classList.remove('bg-gray-700', 'text-white');
              currentRecommendationAddHighlightedYear = null;
            }, 100);
          }
        });
      });
    }

    const optionRect = addToListOption.getBoundingClientRect();
    const menuRect = contextMenu.getBoundingClientRect();

    placeSubmenu(submenu, menuRect, optionRect.top);
    submenu.classList.remove('hidden');
  }

  /**
   * Show the lists submenu for a specific year.
   */
  function showRecommendationAddListsSubmenu(year, yearButton, listsByYear) {
    const listsSubmenu = document.getElementById(
      'recommendationAddListsSubmenu'
    );
    const yearSubmenu = document.getElementById('recommendationAddSubmenu');

    if (!listsSubmenu || !yearSubmenu) return;

    if (
      currentRecommendationAddHighlightedYear &&
      currentRecommendationAddHighlightedYear !== year
    ) {
      const prevBtn = yearSubmenu.querySelector(
        `[data-add-year="${currentRecommendationAddHighlightedYear}"]`
      );
      if (prevBtn) {
        prevBtn.classList.remove('bg-gray-700', 'text-white');
      }
    }

    yearButton.classList.add('bg-gray-700', 'text-white');
    currentRecommendationAddHighlightedYear = year;

    const yearLists = listsByYear[year] || [];

    if (yearLists.length === 0) {
      listsSubmenu.classList.add('hidden');
      return;
    }

    listsSubmenu.innerHTML = yearLists
      .map(
        (listId) => `
        <button class="block text-left px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-white transition-colors whitespace-nowrap w-full" data-add-target-list="${listId}">
          <span class="mr-2">\u2022</span>${escapeHtml(getLists()[listId]?.name || listId)}
        </button>
      `
      )
      .join('');

    listsSubmenu.querySelectorAll('[data-add-target-list]').forEach((btn) => {
      applyTargetLock(btn, btn.dataset.addTargetList);
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const targetListId = btn.dataset.addTargetList;

        document
          .getElementById('recommendationContextMenu')
          ?.classList.add('hidden');
        yearSubmenu.classList.add('hidden');
        listsSubmenu.classList.add('hidden');

        await addRecommendationToList(targetListId);
      });
    });

    listsSubmenu.onmouseenter = () => {
      if (recommendationAddListsHideTimeout) {
        clearTimeout(recommendationAddListsHideTimeout);
        recommendationAddListsHideTimeout = null;
      }
    };

    listsSubmenu.onmouseleave = (e) => {
      const yearMenu = document.getElementById('recommendationAddSubmenu');
      const toYearSubmenu =
        yearMenu &&
        (e.relatedTarget === yearMenu || yearMenu.contains(e.relatedTarget));

      if (!toYearSubmenu) {
        recommendationAddListsHideTimeout = setTimeout(() => {
          listsSubmenu.classList.add('hidden');
          if (currentRecommendationAddHighlightedYear) {
            const yearBtn = yearMenu?.querySelector(
              `[data-add-year="${currentRecommendationAddHighlightedYear}"]`
            );
            if (yearBtn) {
              yearBtn.classList.remove('bg-gray-700', 'text-white');
            }
            currentRecommendationAddHighlightedYear = null;
          }
        }, 100);
      }
    };

    const yearRect = yearButton.getBoundingClientRect();
    const yearSubmenuRect = yearSubmenu.getBoundingClientRect();

    placeSubmenu(listsSubmenu, yearSubmenuRect, yearRect.top, undefined, {
      parentSide: yearSubmenu.dataset.submenuSide,
    });
    listsSubmenu.classList.remove('hidden');
  }

  // ============ ADD TO LIST ============

  /**
   * Add a recommendation album to a user's list.
   * Shared by both desktop and mobile flows.
   */
  async function addRecommendationToList(targetListId) {
    if (!currentRecommendationContext) {
      showToast('No album selected', 'error');
      return;
    }

    const { rec } = currentRecommendationContext;
    const targetMeta = getLists()[targetListId];
    const targetListName = targetMeta?.name || 'Unknown';

    let targetAlbums = getListData(targetListId);

    if (!targetAlbums) {
      try {
        const data = await apiCall(
          `/api/lists/${encodeURIComponent(targetListId)}`
        );
        setListData(targetListId, data);
        targetAlbums = data;
      } catch (_err) {
        showToast('Failed to load list data', 'error');
        currentRecommendationContext = null;
        return;
      }
    }

    const key = `${rec.artist}::${rec.album}`.toLowerCase();
    const isDuplicate = targetAlbums?.some(
      (a) => `${a.artist}::${a.album}`.toLowerCase() === key
    );

    if (isDuplicate) {
      showToast(`"${rec.album}" is already in "${targetListName}"`, 'info');
      currentRecommendationContext = null;
      return;
    }

    const albumToAdd = {
      album_id: rec.album_id,
      artist: rec.artist,
      album: rec.album,
      release_date: rec.release_date || null,
      country: rec.country || null,
      genre_1: rec.genre_1 || null,
      genre_2: rec.genre_2 || null,
    };

    try {
      await apiCall(`/api/lists/${encodeURIComponent(targetListId)}/items`, {
        method: 'PATCH',
        body: JSON.stringify({ added: [albumToAdd] }),
      });

      showToast(`Added "${rec.album}" to "${targetListName}"`, 'success');

      const listMetadata = getLists()[targetListId];
      if (listMetadata) {
        listMetadata._data = null;
      }
    } catch (_err) {
      showToast('Failed to add album to list', 'error');
    }

    currentRecommendationContext = null;
  }

  // ============ PUBLIC API ============

  stateEvents.subscribe(['shared-views', 'list-membership', 'albums'], () => {
    const year = getCurrentRecommendationsYear();
    if (year != null) return selectRecommendations(year);
  });
  const reconcileLayout = () => {
    const view = visibleRecommendations;
    if (view && getCurrentRecommendationsYear() === view.year)
      displayRecommendations(view.recommendations, view.year, view.locked);
  };
  stateEvents.subscribe('preference:dateFormat', reconcileLayout);
  onViewportChange(reconcileLayout);

  return {
    recommendAlbum,
    selectRecommendations,
    initializeRecommendationContextMenu,
    // Expose for hideAllContextMenus in app.js
    getContext: () => currentRecommendationContext,
    clearContext: () => {
      currentRecommendationContext = null;
    },
    clearHighlightState: () => {
      currentRecommendationAddHighlightedYear = null;
    },
  };
}
