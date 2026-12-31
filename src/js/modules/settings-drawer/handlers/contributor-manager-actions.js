import { accessList } from '../renderers/access-list.js';
/**
 * Settings drawer contributor manager flows.
 *
 * Owns the contributor access modal and save workflow.
 */

export function createSettingsContributorManagerActions(deps = {}) {
  const doc =
    deps.doc || (typeof document !== 'undefined' ? document : undefined);
  const setTimeoutFn = deps.setTimeoutFn || setTimeout;

  const {
    apiCall,
    showToast,
    categoryData,
    loadCategoryData,
    createSettingsModalBase,
  } = deps;

  async function createContributorModal(year) {
    const { modal, close, open } = createSettingsModalBase({
      id: `contributor-modal-${year}`,
      eyebrow: `Contributors · ${year}`,
      title: 'Manage contributors',
      bodyHtml: `
          <div class="text-center py-4">
            <i class="fas fa-spinner fa-spin text-ornament"></i>
            <p class="text-gray-400 mt-2">Loading eligible users...</p>
          </div>`,
      footerHtml: `
          <button id="cancelContributorBtn-${year}" class="btn-modal-cancel">Cancel</button>
          <button id="saveContributorBtn-${year}" class="btn-primary" disabled>Save changes</button>`,
      maxWidth: '600px',
      startHidden: true,
    });

    const cancelBtn = modal.querySelector(`#cancelContributorBtn-${year}`);
    const saveBtn = modal.querySelector(`#saveContributorBtn-${year}`);

    cancelBtn?.addEventListener('click', close);

    const originalState = new Map();
    const currentState = new Map();

    try {
      const response = await apiCall(
        `/api/aggregate-list/${year}/eligible-users`
      );
      const body = modal.querySelector('.settings-modal-body');

      if (!response.eligibleUsers || response.eligibleUsers.length === 0) {
        body.innerHTML =
          '<p class="text-faint text-sm text-center py-4">No users have main lists for this year.</p>';
        saveBtn.disabled = true;
        return { modal, open };
      }

      const eligibleUsers = response.eligibleUsers;
      const initialContributorCount = eligibleUsers.filter(
        (user) => user.is_contributor
      ).length;

      eligibleUsers.forEach((user) => {
        originalState.set(user.user_id, user.is_contributor);
        currentState.set(user.user_id, user.is_contributor);
      });

      body.innerHTML = `
        <p class="settings-description" role="status">
          <span id="contributor-count-${year}">${initialContributorCount}</span> of ${eligibleUsers.length} selected
        </p>
        ${accessList(eligibleUsers, { year, contributors: true })}`;

      const updateCount = () => {
        const checkedCount = Array.from(currentState.values()).filter(
          (value) => value
        ).length;
        const countEl = doc.getElementById(`contributor-count-${year}`);
        if (countEl) {
          countEl.textContent = checkedCount;
        }

        const hasChanges = Array.from(originalState.entries()).some(
          ([userId, originalValue]) =>
            currentState.get(userId) !== originalValue
        );
        saveBtn.disabled = !hasChanges;
        saveBtn.textContent = hasChanges ? 'Save changes' : 'No changes';
      };

      body.querySelectorAll('.contributor-checkbox').forEach((checkbox) => {
        checkbox.addEventListener('change', (e) => {
          const userId = e.target.dataset.userId;
          const isChecked = e.target.checked;
          currentState.set(userId, isChecked);
          updateCount();
        });
      });

      function selectAll(checked) {
        body.querySelectorAll('.contributor-checkbox').forEach((checkbox) => {
          checkbox.checked = checked;
          currentState.set(checkbox.dataset.userId, checked);
        });
        updateCount();
      }

      body
        .querySelector(`#selectAllBtn-${year}`)
        ?.addEventListener('click', () => selectAll(true));
      body
        .querySelector(`#deselectAllBtn-${year}`)
        ?.addEventListener('click', () => selectAll(false));

      updateCount();

      saveBtn.addEventListener('click', async () => {
        const hasChanges = Array.from(originalState.entries()).some(
          ([userId, originalValue]) =>
            currentState.get(userId) !== originalValue
        );

        if (!hasChanges) {
          showToast('No changes to save', 'info');
          return;
        }

        const finalContributorIds = Array.from(currentState.entries())
          .filter(([, isContributor]) => isContributor)
          .map(([userId]) => userId);

        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving...';

        try {
          const saveResponse = await apiCall(
            `/api/aggregate-list/${year}/contributors`,
            {
              method: 'PUT',
              body: JSON.stringify({ userIds: finalContributorIds }),
            }
          );

          if (saveResponse.success) {
            showToast(
              `Updated ${finalContributorIds.length} contributor${finalContributorIds.length !== 1 ? 's' : ''}`,
              'success'
            );

            categoryData.admin = null;
            await loadCategoryData('admin');
            close();
          } else {
            throw new Error(
              saveResponse.error || 'Failed to save contributors'
            );
          }
        } catch (error) {
          console.error('Error saving contributors:', error);
          const errorMsg =
            error.data?.error || error.message || 'Failed to save contributors';
          showToast(errorMsg, 'error');
          saveBtn.disabled = false;
          saveBtn.textContent = 'Save changes';
        }
      });
    } catch (error) {
      console.error('Error loading contributor manager:', error);
      const body = modal.querySelector('.settings-modal-body');
      body.innerHTML =
        '<p class="text-danger text-sm text-center py-4">Error loading users. Please try again.</p>';
      saveBtn.disabled = true;
    }

    return { modal, open };
  }

  async function handleShowContributorManager(year) {
    const { modal, open } = await createContributorModal(year);
    doc.body.appendChild(modal);

    // Open on the next tick so the entrance transition fires after the element
    // is in the DOM.
    setTimeoutFn(() => open(), 10);
  }

  return {
    handleShowContributorManager,
  };
}
