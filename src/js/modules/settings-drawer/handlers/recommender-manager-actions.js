import { escapeHtml } from '../../../utils/html-utils.js';
/**
 * Settings drawer recommender manager flows.
 *
 * Owns the recommender access modal and save workflow.
 */

export function createSettingsRecommenderManagerActions(deps = {}) {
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

  async function createRecommenderModal(year) {
    const { modal, close, open } = createSettingsModalBase({
      id: `recommender-modal-${year}`,
      eyebrow: `Recommenders · ${year}`,
      title: 'Manage recommenders',
      bodyHtml: `
          <div class="text-center py-4">
            <i class="fas fa-spinner fa-spin text-ornament"></i>
            <p class="text-gray-400 mt-2">Loading users...</p>
          </div>`,
      footerHtml: `
          <button id="cancelRecommenderBtn-${year}" class="btn-modal-cancel">Cancel</button>
          <button id="saveRecommenderBtn-${year}" class="btn-primary" disabled>Save changes</button>`,
      maxWidth: '600px',
      startHidden: true,
    });

    const cancelBtn = modal.querySelector(`#cancelRecommenderBtn-${year}`);
    const saveBtn = modal.querySelector(`#saveRecommenderBtn-${year}`);

    cancelBtn?.addEventListener('click', close);

    try {
      const response = await apiCall(
        `/api/recommendations/${year}/eligible-users`
      );
      const body = modal.querySelector('.settings-modal-body');

      if (!response.users || response.users.length === 0) {
        body.innerHTML =
          '<p class="text-faint text-sm text-center py-4">No approved users found.</p>';
        saveBtn.disabled = true;
        return { modal, open };
      }

      const users = response.users;
      const original = new Set(
        users
          .filter((user) => user.has_access)
          .map((user) => String(user.user_id))
      );
      const restricted = original.size > 0;
      let html = `
        <fieldset class="settings-access">
          <legend class="settings-label">Who can recommend albums?</legend>
          <label><input type="radio" name="access" value="everyone" ${restricted ? '' : 'checked'}> Everyone</label>
          <label><input type="radio" name="access" value="selected" ${restricted ? 'checked' : ''}> Selected members</label>
        </fieldset>
        <div id="recommender-members" ${restricted ? '' : 'hidden'}>
          <div class="settings-row-control">
            <button id="selectAllRecsBtn-${year}" class="settings-button">Select all</button>
            <button id="deselectAllRecsBtn-${year}" class="settings-button">Clear all</button>
          </div>
          <p class="settings-description" role="status" id="recommender-count-${year}"></p>
        <div class="space-y-2 max-h-96 overflow-y-auto" id="recommender-list-${year}">
      `;

      users.forEach((user) => {
        const isChecked = user.has_access ? 'checked' : '';
        html += `
          <label class="flex items-center gap-3 p-2 bg-gray-900/50 rounded-sm cursor-pointer hover:bg-gray-800/50 transition border border-gray-700/50">
            <input type="checkbox"
                   class="recommender-checkbox w-5 h-5 rounded-sm border-gray-600 bg-gray-800 text-blue-600 focus:ring-blue-500 focus:ring-offset-gray-900"
                   data-user-id="${escapeHtml(user.user_id)}"
                   ${isChecked}>
            <div class="flex-1 min-w-0">
              <span class="text-white font-medium">${escapeHtml(user.username || 'Unknown')}</span>
            </div>
            <span class="text-xs text-faint wrap-anywhere max-w-[150px]">${escapeHtml(user.email || '')}</span>
          </label>
        `;
      });

      html += '</div></div>';
      body.innerHTML = html;

      const selected = modal.querySelector('input[value="selected"]');
      const members = modal.querySelector('#recommender-members');
      const count = modal.querySelector(`#recommender-count-${year}`);
      const boxes = [...modal.querySelectorAll('.recommender-checkbox')];
      const selection = () =>
        selected.checked
          ? boxes.filter((box) => box.checked).map((box) => box.dataset.userId)
          : [];

      function update() {
        members.hidden = !selected.checked;
        const ids = selection();
        const invalid = selected.checked && ids.length === 0;
        count.textContent = invalid
          ? 'Choose at least one member.'
          : `${ids.length} of ${users.length} selected`;
        const unchanged =
          original.size === ids.length && ids.every((id) => original.has(id));
        saveBtn.disabled = invalid || unchanged;
      }
      modal
        .querySelectorAll('input')
        .forEach((input) => input.addEventListener('change', update));
      function selectAll(checked) {
        boxes.forEach((box) => {
          box.checked = checked;
        });
        update();
      }
      modal
        .querySelector(`#selectAllRecsBtn-${year}`)
        .addEventListener('click', () => selectAll(true));
      modal
        .querySelector(`#deselectAllRecsBtn-${year}`)
        .addEventListener('click', () => selectAll(false));
      update();

      saveBtn.addEventListener('click', async () => {
        if (saveBtn.disabled) return;
        const selectedUserIds = selection();
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving...';

        try {
          const saveResponse = await apiCall(
            `/api/recommendations/${year}/access`,
            {
              method: 'PUT',
              body: JSON.stringify({ userIds: selectedUserIds }),
            }
          );

          if (saveResponse.success) {
            showToast(
              selectedUserIds.length === 0
                ? `Recommendations for ${year} are now open to all users`
                : `Recommendation access updated for ${year}`,
              'success'
            );
            close();

            categoryData.admin = null;
            await loadCategoryData('admin');
          } else {
            throw new Error(saveResponse.error || 'Failed to save');
          }
        } catch (error) {
          console.error('Error saving recommender access:', error);
          const errorMsg =
            error.data?.error || error.message || 'Failed to save access list';
          showToast(errorMsg, 'error');
          saveBtn.disabled = false;
          saveBtn.textContent = 'Save changes';
        }
      });
    } catch (error) {
      console.error('Error loading recommender manager:', error);
      const body = modal.querySelector('.settings-modal-body');
      body.innerHTML =
        '<p class="text-danger text-sm text-center py-4">Error loading users. Please try again.</p>';
      saveBtn.disabled = true;
    }

    return { modal, open };
  }

  async function handleShowRecommenderManager(year) {
    const { modal, open } = await createRecommenderModal(year);
    doc.body.appendChild(modal);

    // Open on the next tick so the entrance transition fires after the element
    // is in the DOM.
    setTimeoutFn(() => open(), 10);
  }

  return {
    handleShowRecommenderManager,
  };
}
