import { stateEvents } from './state-events.js';
import {
  renderSettingsNavigation,
  sectionId,
} from '../../../templates/settings-navigation.mjs';
import { createSectionView } from './settings-drawer/section-view.js';
/**
 * Settings Drawer Module
 *
 * Manages the slide-over settings drawer with category navigation
 * and hybrid auto-save behavior.
 *
 * @module settings-drawer
 */

import { isMobileViewport, onViewportChange } from '../utils/viewport.js';
import { createFocusManager, enterDialog } from './modal-a11y.js';
import { openDuplicateReviewModal } from './duplicate-review-modal.js';
import { openManualAlbumAudit } from './manual-album-audit-modal.js';
import { createSettingsModal as createSettingsModalBase } from './ui-factories.js';
import {
  getToggleableColumns,
  getColumnSaveStatus,
  saveColumnVisibility,
  isColumnVisible,
  toggleColumn as toggleColumnVisibility,
} from './column-config.js';
import { createSettingsDataLoaders } from './settings-drawer/data-loaders.js';
import { createSettingsCoreRenderers } from './settings-drawer/renderers/core-renderers.js';
import { createSettingsPreferencesRenderer } from './settings-drawer/renderers/preferences-renderer.js';
import { createSettingsAdminRenderer } from './settings-drawer/renderers/admin-renderer.js';
import { createSettingsAccountActions } from './settings-drawer/handlers/account-actions.js';
import { createSettingsPreferenceActions } from './settings-drawer/handlers/preference-actions.js';
import { createSettingsTelegramActions } from './settings-drawer/handlers/telegram-actions.js';
import { createSettingsAdminActions } from './settings-drawer/handlers/admin-actions.js';
import { createSettingsAlbumSummaryActions } from './settings-drawer/handlers/album-summary-actions.js';
import { createSettingsAlbumImageActions } from './settings-drawer/handlers/album-image-actions.js';
import { createSettingsAvailabilityActions } from './settings-drawer/handlers/availability-actions.js';
import { createSettingsAdminUserActions } from './settings-drawer/handlers/admin-user-actions.js';
import { createSettingsAdminHistoricalImportActions } from './settings-drawer/handlers/admin-historical-import-actions.js';
import { createSettingsAggregateActions } from './settings-drawer/handlers/aggregate-actions.js';
import { createSettingsContributorManagerActions } from './settings-drawer/handlers/contributor-manager-actions.js';
import { createSettingsRecommenderManagerActions } from './settings-drawer/handlers/recommender-manager-actions.js';
import { createSettingsCoreHandlers } from './settings-drawer/handlers/core-handlers.js';
import { createSettingsAuditHandlers } from './settings-drawer/handlers/audit-handlers.js';
import { createSettingsAdminHandlers } from './settings-drawer/handlers/admin-handlers.js';
import { createSettingsPhoneNav } from './settings-drawer/phone-nav.js';
import { getCurrentListId, getCurrentUser } from './app-state.js';

const DRAWER_CLOSE_FALLBACK_MS = 350;

/**
 * Create settings drawer utilities with injected dependencies
 * @param {Object} deps - Dependencies
 * @param {Function} deps.showToast - Toast notification function
 * @param {Function} deps.showConfirmation - Modal confirmation function
 * @param {Function} deps.apiCall - API call function
 * @param {Function} deps.refreshLockedYearStatus - Refresh lock UI for one year
 */
export function createSettingsDrawer(deps = {}) {
  const showToast = deps.showToast || (() => {});
  const showConfirmation =
    deps.showConfirmation || (() => Promise.resolve(false));
  const apiCall =
    deps.apiCall || (() => Promise.reject(new Error('apiCall not provided')));
  const refreshLockedYearStatus = deps.refreshLockedYearStatus;
  const refreshCommunityLists = deps.refreshCommunityLists;
  const refreshAotyYears = deps.refreshAotyYears;
  const setTimeoutFn = deps.setTimeout || globalThis.setTimeout;
  const clearTimeoutFn = deps.clearTimeout || globalThis.clearTimeout;

  let currentCategory = 'account';
  const categoryData = {};
  const categoryLoadPromises = {};
  const categoryVersions = new Map();
  const view = createSectionView({ navigate, refresh: loadCategoryData });
  let isOpen = false;
  let closeTimer = null;
  let focusManager;
  let layer;

  function finishClose(drawer) {
    if (isOpen) return;

    if (closeTimer !== null) {
      clearTimeoutFn(closeTimer);
      closeTimer = null;
    }

    drawer.hidden = true;
  }

  const {
    loadAccountData,
    loadIntegrationsData,
    loadVisualData,
    loadPreferencesData,
    loadStatsData,
    loadAdminData,
  } = createSettingsDataLoaders({ apiCall });

  const {
    renderAccountCategory,
    renderIntegrationsCategory,
    renderVisualCategory,
    renderStatsCategory,
  } = createSettingsCoreRenderers({
    categoryData,
    getToggleableColumns,
    isColumnVisible,
  });

  const { renderPreferencesCategory } = createSettingsPreferencesRenderer();
  const { renderAdminCategory } = createSettingsAdminRenderer();

  const {
    handleEditEmail,
    handleSaveEmail,
    handleCancelEmail,
    handleChangePassword,
    handleEditUsername,
    handleSaveUsername,
    handleCancelUsername,
    handleRequestAdmin,
  } = createSettingsAccountActions({
    categoryData,
    renderCategoryContent,
    onAdminGranted() {
      document.querySelector('.settings-drawer-nav').innerHTML =
        renderSettingsNavigation('admin');
    },
    showToast,
    showConfirmation,
    apiCall,
    loadCategoryData,
    createSettingsModalBase,
  });

  const {
    handleDisconnect,
    handleMusicServiceChange,
    handleSyncPreferences,
    handleSetTimeRange,
    handleAccentColorChange,
    handleTimeFormatChange,
    handleDateFormatChange,
  } = createSettingsPreferenceActions({
    categoryData,
    showConfirmation,
    apiCall,
    showToast,
    loadCategoryData,
  });

  const {
    showColumnSaveStatus,
    attachAccountHandlers,
    attachIntegrationsHandlers,
    attachVisualHandlers,
    attachPreferencesHandlers,
    attachStatsHandlers,
  } = createSettingsCoreHandlers({
    getColumnSaveStatus,
    saveColumnVisibility,
    categoryData,
    loadCategoryData,
    handleEditEmail,
    handleSaveEmail,
    handleCancelEmail,
    handleChangePassword,
    handleEditUsername,
    handleSaveUsername,
    handleCancelUsername,
    handleRequestAdmin,
    handleDisconnect,
    handleMusicServiceChange,
    handleAccentColorChange,
    handleTimeFormatChange,
    handleDateFormatChange,
    toggleColumnVisibility,
    handleSyncPreferences,
    handleSetTimeRange,
  });

  const { handleScanDuplicates, handleAuditManualAlbums } =
    createSettingsAuditHandlers({
      apiCall,
      showToast,
      openDuplicateReviewModal,
      openManualAlbumAudit,
    });

  const {
    handleConfigureTelegram,
    handleDisconnectTelegram,
    handleToggleTelegramRecommendations,
    handleTestTelegramRecommendations,
  } = createSettingsTelegramActions({
    createSettingsModalBase,
    showToast,
    apiCall,
    categoryData,
    loadCategoryData,
    showConfirmation,
  });

  const {
    handleAdminEventAction,
    handleDownloadBackup,
    handleRestoreDatabase,
  } = createSettingsAdminActions({
    showConfirmation,
    apiCall,
    showToast,
    categoryData,
    loadCategoryData,
    createSettingsModalBase,
  });

  const {
    handleGrantAdmin,
    handleRevokeAdmin,
    handleViewUserLists,
    handleDeleteUser,
  } = createSettingsAdminUserActions({
    showConfirmation,
    apiCall,
    showToast,
    categoryData,
    loadCategoryData,
    createSettingsModalBase,
  });

  const { handleHistoricalListImport } =
    createSettingsAdminHistoricalImportActions({
      apiCall,
      showToast,
      categoryData,
      createSettingsModalBase,
    });

  let albumSummaryPollInterval = null;

  const {
    loadAlbumSummaryStats,
    pollAlbumSummaryStatus,
    handleFetchAlbumSummaries,
    handleStopAlbumSummaries,
    applySummaryStatsPayload,
  } = createSettingsAlbumSummaryActions({
    apiCall,
    showToast,
    categoryData,
    getAlbumSummaryPollInterval: () => albumSummaryPollInterval,
    setAlbumSummaryPollInterval: (value) => {
      albumSummaryPollInterval = value;
    },
  });

  const {
    loadAlbumImageStats,
    handleRefetchAlbumImages,
    handleStopRefetchImages,
    applyImageStatsPayload,
  } = createSettingsAlbumImageActions({
    apiCall,
    showToast,
    showConfirmation,
    categoryData,
  });

  const {
    loadAvailabilityStats,
    handleResolveAvailability,
    handleReresolveAvailability,
    handleStopAvailability,
    applyAvailabilityStatsPayload,
  } = createSettingsAvailabilityActions({
    apiCall,
    showToast,
    showConfirmation,
    categoryData,
  });

  const { handleShowContributorManager } =
    createSettingsContributorManagerActions({
      apiCall,
      showToast,
      categoryData,
      loadCategoryData,
      createSettingsModalBase,
    });

  const { handleShowRecommenderManager } =
    createSettingsRecommenderManagerActions({
      apiCall,
      showToast,
      categoryData,
      loadCategoryData,
      createSettingsModalBase,
    });

  const {
    handleConfirmAggregateReveal,
    handleRevokeAggregateConfirm,
    handleToggleYearLock,
    handleScheduleYearLock,
    syncScheduledLocks,
    handleToggleRecommendationLock,
    handleRecomputeAggregateList,
    handleAuditAggregateList,
  } = createSettingsAggregateActions({
    showConfirmation,
    apiCall,
    showToast,
    categoryData,
    loadCategoryData,
    createSettingsModalBase,
    refreshLockedYearStatus,
    refreshCommunityLists,
    refreshAotyYears,
  });

  deps.onYearLocksLoaded?.(syncScheduledLocks);

  const { attachAdminHandlers } = createSettingsAdminHandlers({
    createSettingsModalBase,
    showConfirmation,
    apiCall,
    showToast,
    loadAlbumSummaryStats,
    pollAlbumSummaryStatus,
    getAlbumSummaryPollInterval: () => albumSummaryPollInterval,
    setAlbumSummaryPollInterval: (value) => {
      albumSummaryPollInterval = value;
    },
    loadAlbumImageStats,
    loadAvailabilityStats,
    applySummaryStatsPayload,
    applyImageStatsPayload,
    applyAvailabilityStatsPayload,
    categoryData,
    handleAdminEventAction,
    handleConfigureTelegram,
    handleDisconnectTelegram,
    handleToggleTelegramRecommendations,
    handleTestTelegramRecommendations,
    handleDownloadBackup,
    handleRestoreDatabase,
    handleGrantAdmin,
    handleRevokeAdmin,
    handleViewUserLists,
    handleDeleteUser,
    handleHistoricalListImport,
    handleConfirmAggregateReveal,
    handleRevokeAggregateConfirm,
    handleRecomputeAggregateList,
    handleAuditAggregateList,
    handleShowContributorManager,
    handleToggleYearLock,
    handleScheduleYearLock,
    handleToggleRecommendationLock,
    handleShowRecommenderManager,
    handleFetchAlbumSummaries,
    handleStopAlbumSummaries,
    handleRefetchAlbumImages,
    handleStopRefetchImages,
    handleResolveAvailability,
    handleReresolveAvailability,
    handleStopAvailability,
    handleScanDuplicates,
    handleAuditManualAlbums,
  });

  // Gothic Precision on phones: a list of sections that drills into each one.
  const phoneNav = createSettingsPhoneNav({
    isActive: isMobileViewport,
    getCurrentCategory: () => currentCategory,
    getCurrentUser,
    openCategory: async (categoryId) => {
      if (categoryId === 'admin' && currentCategory === 'admin')
        return loadCategoryData('admin');
      if (categoryId !== currentCategory) {
        await switchCategory(categoryId);
        return;
      }
      // A pending load renders the section itself (or its error) when done.
      if (categoryData[categoryId]) renderCategoryContent(categoryId);
      else await ensureCategoryDataLoaded(categoryId);
    },
  });
  onViewportChange((mobile) => {
    phoneNav.syncToViewport();
    if (!mobile && isOpen && !categoryData[currentCategory])
      void ensureCategoryDataLoaded(currentCategory);
  });

  /**
   * Open the settings drawer
   */
  function openDrawer(target) {
    const drawer = document.getElementById('settingsDrawer');
    if (!drawer || isOpen) return;

    if (closeTimer !== null) {
      clearTimeoutFn(closeTimer);
      closeTimer = null;
    }

    drawer.hidden = false;
    drawer.setAttribute('aria-hidden', 'false');
    phoneNav.showHome();
    // Paint the translated closed state before starting the slide-in transition.
    drawer.getBoundingClientRect();
    drawer.classList.add('open');
    isOpen = true;
    layer = enterDialog(drawer, focusManager);

    // Hide FAB on mobile
    const fab = document.getElementById('addAlbumFAB');
    if (fab) {
      fab.style.opacity = '0';
      fab.style.pointerEvents = 'none';
    }

    if (target === 'integrations') navigate(target, true);
    else if (!isMobileViewport() && currentCategory === 'admin')
      void loadCategoryData('admin');
    else if (!isMobileViewport() && !categoryData[currentCategory])
      void ensureCategoryDataLoaded(currentCategory);
  }

  function navigate(id, focus = false) {
    if (focus && isMobileViewport()) return phoneNav.openSection(id);
    void switchCategory(id);
    if (focus) document.querySelector('.settings-section-title')?.focus();
  }

  async function ensureCategoryDataLoaded(categoryId) {
    if (categoryData[categoryId]) {
      return categoryData[categoryId];
    }

    if (!categoryLoadPromises[categoryId]) {
      categoryLoadPromises[categoryId] = loadCategoryData(categoryId).finally(
        () => {
          delete categoryLoadPromises[categoryId];
        }
      );
    }

    await categoryLoadPromises[categoryId];
    return categoryData[categoryId];
  }

  /**
   * Close the settings drawer
   */
  function closeDrawer() {
    const drawer = document.getElementById('settingsDrawer');
    if (!drawer || !isOpen) return;

    drawer.classList.remove('open');
    isOpen = false;
    layer.leave();
    layer = null;
    drawer.setAttribute('aria-hidden', 'true');
    if (closeTimer !== null) {
      clearTimeoutFn(closeTimer);
    }
    closeTimer = setTimeoutFn(
      () => finishClose(drawer),
      DRAWER_CLOSE_FALLBACK_MS
    );

    // Restore FAB visibility
    const fab = document.getElementById('addAlbumFAB');
    const currentList = getCurrentListId();

    if (fab) {
      // Only show FAB if there's a current list (matches mobile menu pattern)
      if (currentList) {
        fab.style.opacity = '';
        fab.style.pointerEvents = 'auto';
      }
    }
  }

  async function switchCategory(categoryId) {
    if (categoryId === 'admin' && getCurrentUser()?.role !== 'admin') return;
    if (categoryId === currentCategory && categoryData[categoryId]) return;
    document.querySelectorAll('.settings-nav-item').forEach((btn) => {
      const active = btn.dataset.category === sectionId(categoryId);
      btn.classList.toggle('active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    currentCategory = categoryId;
    if (categoryId === 'admin' && categoryData.admin)
      return loadCategoryData('admin');
    if (!categoryData[categoryId]) {
      if (categoryLoadPromises[categoryId]) view.loading(categoryId);
      return ensureCategoryDataLoaded(categoryId);
    }
    renderCategoryContent(categoryId);
  }

  const loaders = {
    account: loadAccountData,
    integrations: loadIntegrationsData,
    visual: loadVisualData,
    preferences: loadPreferencesData,
    stats: loadStatsData,
    admin: loadAdminData,
  };

  async function loadCategoryData(categoryId) {
    const version = (categoryVersions.get(categoryId) || 0) + 1;
    categoryVersions.set(categoryId, version);
    const contentEl = document.getElementById('settingsCategoryContent');
    if (!contentEl) return;

    if (currentCategory === categoryId) view.loading(categoryId);
    try {
      const data = await loaders[categoryId]();
      if (categoryVersions.get(categoryId) !== version) return;
      const previous = categoryData[categoryId];
      if (categoryId === 'preferences' && previous) {
        if (data.failed && previous.hasData)
          Object.assign(data, previous, { failed: true });
        for (const key of ['period', 'breakdown', 'syncError'])
          data[key] = previous[key];
      }
      categoryData[categoryId] = data;
      renderCategoryContent(categoryId);
    } catch (error) {
      if (
        categoryVersions.get(categoryId) !== version ||
        currentCategory !== categoryId
      )
        return;
      console.error('Error loading category data:', error);
      view.error(categoryId);
    }
  }

  const renderers = {
    account: [renderAccountCategory, attachAccountHandlers],
    integrations: [renderIntegrationsCategory, attachIntegrationsHandlers],
    visual: [renderVisualCategory, attachVisualHandlers],
    preferences: [renderPreferencesCategory, attachPreferencesHandlers],
    stats: [renderStatsCategory, attachStatsHandlers],
    admin: [renderAdminCategory, attachAdminHandlers],
  };

  function renderCategoryContent(categoryId) {
    if (currentCategory !== categoryId) return;
    const data = categoryData[categoryId] || {};
    const [render, attach] = renderers[categoryId];
    const unavailable = categoryId === 'admin' && !data.hasData;
    view.show(categoryId, render(data), unavailable ? null : attach);
  }

  /**
   * Initialize the drawer
   */
  function initialize() {
    const drawer = document.getElementById('settingsDrawer');
    if (!drawer) return;

    stateEvents.subscribe('columns:save', showColumnSaveStatus);
    drawer
      .querySelector('.settings-drawer-nav')
      ?.addEventListener('click', (event) => {
        const item = event.target.closest('[data-category]');
        if (item) navigate(item.dataset.category);
      });

    // Attach backdrop click handler
    const backdrop = drawer.querySelector('.settings-drawer-backdrop');
    if (backdrop) {
      backdrop.addEventListener('click', closeDrawer);
    }

    // Attach close button handler
    const closeBtn = drawer.querySelector('.settings-drawer-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', closeDrawer);
    }

    const panel = drawer.querySelector('.settings-drawer-panel');
    if (panel) focusManager = createFocusManager(panel);
    document.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || !layer?.isTop()) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeDrawer();
      } else focusManager?.handleTab(e);
    });

    // Add swipe-to-close gesture support for mobile
    if (panel) {
      let touchStartX = null;
      let touchStartY = null;
      let isSwiping = false;
      let allowSwipe = false;
      const header = panel.querySelector('.settings-drawer-header');
      const swipeEdgeSize = 44;
      const swipeIntentThreshold = 30;
      const swipeIntentRatio = 2;

      const updateSwipeFeedback = (progress) => {
        if (!closeBtn) return;
        closeBtn.style.opacity = String(1 - progress * 0.4);
        closeBtn.style.transform = `scale(${1 - progress * 0.1})`;
      };

      const resetSwipeFeedback = () => {
        panel.style.transform = '';
        if (backdrop) backdrop.style.opacity = '';
        if (!closeBtn) return;
        closeBtn.style.opacity = '';
        closeBtn.style.transform = '';
      };

      panel.addEventListener(
        'touchstart',
        (e) => {
          // Track the initial touch position for swipe-to-close
          const touch = e.touches[0];
          touchStartX = touch.clientX;
          touchStartY = touch.clientY;
          isSwiping = false;
          allowSwipe =
            (header && header.contains(e.target)) ||
            touchStartX >= window.innerWidth - swipeEdgeSize;
        },
        { passive: true }
      );

      panel.addEventListener(
        'touchmove',
        (e) => {
          if (touchStartX === null) return;
          if (!allowSwipe) return;

          const touch = e.touches[0];
          const deltaX = touch.clientX - touchStartX;
          const deltaY = touch.clientY - touchStartY;

          // Only start swiping if horizontal movement is greater than vertical
          if (
            !isSwiping &&
            Math.abs(deltaX) > Math.abs(deltaY) * swipeIntentRatio &&
            Math.abs(deltaX) > swipeIntentThreshold
          ) {
            isSwiping = true;
          }

          // If swiping right (closing gesture), translate the panel
          if (isSwiping && deltaX > 0) {
            const width = panel.offsetWidth;
            const translateX = Math.min(deltaX, width);
            panel.style.transform = `translateX(${translateX}px)`;
            const progress = translateX / width;
            // Add opacity to backdrop based on swipe progress
            if (backdrop) {
              backdrop.style.opacity = String(1 - progress * 0.5);
            }
            updateSwipeFeedback(progress);
          }
        },
        { passive: true }
      );

      panel.addEventListener(
        'touchend',
        (e) => {
          if (!isSwiping || touchStartX === null || !allowSwipe) {
            touchStartX = null;
            touchStartY = null;
            isSwiping = false;
            allowSwipe = false;
            return;
          }

          const touch = e.changedTouches[0];
          const deltaX = touch.clientX - touchStartX;
          const swipeThreshold = panel.offsetWidth * 0.3; // 30% of panel width

          // Remove inline overrides even if the transition is interrupted.
          resetSwipeFeedback();
          if (deltaX > swipeThreshold) {
            closeDrawer();
          }

          touchStartX = null;
          touchStartY = null;
          isSwiping = false;
          allowSwipe = false;
        },
        { passive: true }
      );

      panel.addEventListener('touchcancel', () => {
        touchStartX = null;
        resetSwipeFeedback();
      });

      panel.addEventListener('transitionend', (event) => {
        if (
          !isOpen &&
          event.target === panel &&
          event.propertyName === 'transform'
        ) {
          finishClose(drawer);
        }
      });
    }
  }

  return {
    openDrawer,
    closeDrawer,
    initialize,
  };
}
