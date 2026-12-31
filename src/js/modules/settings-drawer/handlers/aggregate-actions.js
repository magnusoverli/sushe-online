import { createAggregateAudit } from './aggregate-audit.js';
import { isFinalVote } from '../renderers/admin-years.js';
import { renderYearStats } from '../renderers/admin-metrics.js';
import { openLockSchedule, syncLockSchedule } from '../year-lock-schedule.js';

export function createSettingsAggregateActions(deps = {}) {
  const doc =
    deps.doc || (typeof document !== 'undefined' ? document : undefined);

  const {
    showConfirmation,
    apiCall,
    showToast,
    categoryData,
    loadCategoryData,
    refreshLockedYearStatus,
    refreshCommunityLists,
    refreshAotyYears,
  } = deps;

  async function handleConfirmAggregateReveal(year) {
    const status = findYear(year)?.status;
    const finalVote = isFinalVote(status);
    const confirmed = await showConfirmation(
      'Confirm reveal',
      `Confirm reveal of Aggregate List ${year}?`,
      finalVote
        ? 'This confirmation will publish the list to everyone.'
        : 'Another confirmation will be needed to publish the list.',
      'Confirm reveal'
    );

    if (!confirmed) return;

    try {
      const response = await apiCall(`/api/aggregate-list/${year}/confirm`, {
        method: 'POST',
      });

      if (response.success) {
        if (response.revealed) {
          showToast(`Aggregate List ${year} has been revealed!`, 'success');
        } else {
          showToast(
            'Confirmation added. Waiting for more confirmations.',
            'success'
          );
        }

        categoryData.admin = null;
        await Promise.all([
          loadCategoryData('admin'),
          response.revealed ? refreshCommunityLists?.() : Promise.resolve(),
          response.revealed ? refreshAotyYears?.() : Promise.resolve(),
        ]);
      }
    } catch (error) {
      console.error('Error confirming aggregate reveal:', error);
      const errorMsg =
        error.data?.error || error.message || 'Failed to confirm reveal';
      showToast(errorMsg, 'error');
    }
  }

  async function handleRevokeAggregateConfirm(year) {
    const confirmed = await showConfirmation(
      'Revoke confirmation',
      'Are you sure you want to revoke your confirmation?',
      'This will remove your confirmation for revealing the aggregate list.',
      'Revoke'
    );

    if (!confirmed) return;

    try {
      const response = await apiCall(`/api/aggregate-list/${year}/confirm`, {
        method: 'DELETE',
      });

      if (response.success) {
        showToast('Confirmation revoked', 'success');

        categoryData.admin = null;
        await loadCategoryData('admin');
      }
    } catch (error) {
      console.error('Error revoking aggregate confirm:', error);
      const errorMsg =
        error.data?.error || error.message || 'Failed to revoke confirmation';
      showToast(errorMsg, 'error');
    }
  }

  function findYear(year) {
    return categoryData.admin?.aggregateLists?.find(
      (item) => item.year === year
    );
  }

  function handleScheduleYearLock(year) {
    const item = findYear(year);
    if (item) openLockSchedule(item, { ...deps, doc });
  }

  function syncScheduledLocks(years, _previous, schedules) {
    for (const item of categoryData.admin?.aggregateLists ?? []) {
      const locked = years.includes(item.year);
      if (locked !== Boolean(item.status?.locked)) {
        updateSingleYearLockStatus(item.year, locked);
      }
      if (!locked && schedules) {
        const lockAt =
          schedules.find((entry) => entry.year === item.year)?.lockAt ?? null;
        if (lockAt !== (item.status?.lockAt ?? null)) {
          syncLockSchedule(doc, item, false, lockAt);
        }
      }
    }
  }

  async function handleToggleYearLock(year, isCurrentlyLocked) {
    const action = isCurrentlyLocked ? 'unlock' : 'lock';
    const confirmed = await showConfirmation(
      `${action === 'lock' ? 'Lock' : 'Unlock'} year ${year}`,
      `Are you sure you want to ${action} year ${year}?`,
      action === 'lock'
        ? 'Main lists become read-only for everyone, including admins. This replaces any scheduled lock. Other lists stay editable.'
        : 'Everyone can edit their main lists again. Any lock schedule will be cleared.',
      action === 'lock' ? 'Lock year' : 'Unlock year'
    );

    if (!confirmed) return;

    try {
      const response = await apiCall(`/api/aggregate-list/${year}/${action}`, {
        method: 'POST',
      });

      if (response.success) {
        updateSingleYearLockStatus(year, !isCurrentlyLocked);

        if (typeof refreshLockedYearStatus === 'function') {
          await refreshLockedYearStatus(year);
        }
      }
    } catch (error) {
      console.error(`Error ${action}ing year:`, error);
      const errorMsg =
        error.data?.error || error.message || `Failed to ${action} year`;
      showToast(errorMsg, 'error');
    }
  }

  async function handleToggleRecommendationLock(year, isCurrentlyLocked) {
    const action = isCurrentlyLocked ? 'unlock' : 'lock';
    const confirmed = await showConfirmation(
      `${action === 'lock' ? 'Lock' : 'Unlock'} recommendations for ${year}`,
      `Are you sure you want to ${action} recommendations for ${year}?`,
      action === 'lock'
        ? 'This will prevent users from adding new recommendations for this year.'
        : 'This will allow users to add recommendations for this year again.',
      action === 'lock' ? 'Lock recommendations' : 'Unlock recommendations'
    );

    if (!confirmed) return;

    try {
      const response = await apiCall(`/api/recommendations/${year}/${action}`, {
        method: 'POST',
      });

      if (response.success) {
        showToast(
          `Recommendations for ${year} have been ${action}ed successfully`,
          'success'
        );

        const item = findYear(year);
        const locked = !isCurrentlyLocked;
        if (item) item.recStatus = { ...item.recStatus, locked };
        updateLockControls(
          year,
          locked,
          'recommendation-toggle-lock',
          'recommendation-manage-access',
          'recommendations'
        );
      }
    } catch (error) {
      console.error(`Error ${action}ing recommendations:`, error);
      const errorMsg =
        error.data?.error ||
        error.message ||
        `Failed to ${action} recommendations`;
      showToast(errorMsg, 'error');
    }
  }

  function updateLockControls(year, locked, lockClass, manageClass, label) {
    const button = doc.querySelector(`.${lockClass}[data-year="${year}"]`);
    if (button) {
      button.textContent = `${locked ? 'Unlock' : 'Lock'} ${label}`;
      button.dataset.locked = locked;
    }
    const manage = doc.querySelector(`.${manageClass}[data-year="${year}"]`);
    if (manage) manage.disabled = locked;
  }

  function updateSingleYearLockStatus(year, newLockStatus) {
    const item = findYear(year);
    if (item) syncLockSchedule(doc, item, newLockStatus, null);
    updateLockControls(
      year,
      newLockStatus,
      'aggregate-toggle-lock',
      'aggregate-manage-contributors',
      'year'
    );
    const yearHeader = doc.querySelector(
      `.aggregate-year-toggle[data-year="${year}"]`
    );
    if (yearHeader) {
      const existingLockIcon = yearHeader.querySelector('.fa-lock');
      if (newLockStatus && !existingLockIcon) {
        const lockIcon = doc.createElement('i');
        lockIcon.className = 'fas fa-lock';
        lockIcon.title = 'Year locked';
        yearHeader.appendChild(lockIcon);
      } else if (!newLockStatus && existingLockIcon) {
        existingLockIcon.remove();
      }
    }
  }

  async function handleRecomputeAggregateList(year) {
    const confirmed = await showConfirmation(
      'Recompute aggregate list',
      `Recompute aggregate list for ${year}?`,
      'This will recalculate the aggregate list based on current contributor data.',
      'Recompute',
      null,
      { destructive: false, eyebrow: 'Admin · Yearly lists' }
    );

    if (!confirmed) return;

    try {
      const response = await apiCall(`/api/aggregate-list/${year}/recompute`, {
        method: 'POST',
      });

      if (response.success) {
        showToast(
          `Aggregate list for ${year} recomputed successfully`,
          'success'
        );

        if (response.status && categoryData.admin?.aggregateLists) {
          const item = findYear(year);
          if (item) {
            item.status = response.status;
            if (response.status.stats) item.stats = response.status.stats;
          }

          const yearContent = doc.getElementById(
            `aggregate-year-content-${year}`
          );
          if (yearContent) {
            const stats = response.status.stats;
            const statsGrid = yearContent.querySelector(
              `#aggregate-year-stats-${year}`
            );
            if (statsGrid && stats)
              statsGrid.innerHTML = renderYearStats(stats);
          }
        }
      }
    } catch (error) {
      console.error('Error recomputing aggregate list:', error);
      const errorMsg =
        error.data?.error ||
        error.message ||
        'Failed to recompute aggregate list';
      showToast(errorMsg, 'error');
    }
  }

  return {
    handleConfirmAggregateReveal,
    handleRevokeAggregateConfirm,
    handleToggleYearLock,
    handleScheduleYearLock,
    syncScheduledLocks,
    handleToggleRecommendationLock,
    handleRecomputeAggregateList,
    handleAuditAggregateList: createAggregateAudit(deps),
  };
}
