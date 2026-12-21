import { escapeHtml } from '../../../utils/html-utils.js';
import { timestamp } from '../renderers/settings-elements.js';
/**
 * Settings drawer admin user-management actions.
 *
 * Owns admin grant/revoke/delete and user-list modal behavior.
 */

export function createSettingsAdminUserActions(deps = {}) {
  const {
    showConfirmation,
    apiCall,
    showToast,
    categoryData,
    loadCategoryData,
    createSettingsModalBase,
  } = deps;

  function memberDetails(userId) {
    const user = categoryData.admin?.users?.find(
      (member) => String(member._id) === String(userId)
    );
    return {
      name:
        [user?.username, user?.email].filter(Boolean).join(' · ') ||
        'this user',
      lists: user ? ` and ${Number(user.listCount || 0)} lists` : '',
    };
  }

  async function handleGrantAdmin(userId) {
    const confirmed = await showConfirmation(
      'Grant Admin Access',
      `Grant admin access to ${memberDetails(userId).name}?`,
      'This user will have full administrative privileges.',
      'Grant Admin',
      null,
      { destructive: false, eyebrow: 'Admin · People and access' }
    );

    if (!confirmed) return;

    try {
      const response = await apiCall('/admin/make-admin', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });

      if (response.success) {
        showToast('Admin access granted successfully', 'success');
        categoryData.admin = null;
        await loadCategoryData('admin');
      }
    } catch (error) {
      console.error('Error granting admin:', error);
      const errorMsg =
        error.data?.error || error.message || 'Failed to grant admin access';
      showToast(errorMsg, 'error');
    }
  }

  async function handleRevokeAdmin(userId) {
    const confirmed = await showConfirmation(
      'Revoke Admin Access',
      `Revoke admin access from ${memberDetails(userId).name}?`,
      'This user will lose all administrative privileges.',
      'Revoke Admin'
    );

    if (!confirmed) return;

    try {
      const response = await apiCall('/admin/revoke-admin', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });

      if (response.success) {
        showToast('Admin access revoked successfully', 'success');
        categoryData.admin = null;
        await loadCategoryData('admin');
      }
    } catch (error) {
      console.error('Error revoking admin:', error);
      const errorMsg =
        error.data?.error || error.message || 'Failed to revoke admin access';
      showToast(errorMsg, 'error');
    }
  }

  async function handleViewUserLists(userId) {
    try {
      const response = await apiCall(`/admin/user-lists/${userId}`);

      if (response.lists) {
        // createUserListsModal appends the modal and opens it via the controller.
        createUserListsModal(response.lists, memberDetails(userId).name);
      }
    } catch (error) {
      console.error('Error fetching user lists:', error);
      const errorMsg =
        error.data?.error || error.message || 'Failed to fetch user lists';
      showToast(errorMsg, 'error');
    }
  }

  function createUserListsModal(lists, owner) {
    const { modal, close } = createSettingsModalBase({
      id: 'userListsModal',
      appendToBody: true,
      eyebrow: 'Admin · Users',
      title: 'User lists',
      bodyHtml: `<p class="settings-description">${escapeHtml(owner)}</p>
          ${
            lists.length === 0
              ? `
            <p class="text-gray-400 text-center py-8">This user has no lists.</p>
          `
              : `
            <div class="space-y-2 max-h-96 overflow-y-auto">
              ${lists
                .map(
                  (list) => `
                <div class="flex items-center justify-between py-2 px-3 bg-gray-800/50 rounded-sm border border-gray-700/50">
                  <div>
                    <div class="text-white font-medium">${escapeHtml(list.name || 'Unnamed List')}</div>
                    <div class="text-xs text-gray-400 mt-1">
                      ${list.albumCount || 0} albums
                      ${list.createdAt ? ` • Created ${timestamp(list.createdAt)}` : ''}
                    </div>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>
          `
          }`,
      footerHtml: `
          <button id="closeUserListsBtn" class="btn-modal-cancel">Close</button>`,
      maxWidth: '32rem',
    });

    const closeUserListsBtn = modal.querySelector('#closeUserListsBtn');
    closeUserListsBtn?.addEventListener('click', close);

    return modal;
  }

  async function handleDeleteUser(userId) {
    const confirmed = await showConfirmation(
      'Delete User',
      `Permanently delete ${memberDetails(userId).name}${memberDetails(userId).lists}?`,
      'This will permanently delete the user and all their data. This action cannot be undone.',
      'Delete User'
    );

    if (!confirmed) return;

    try {
      const response = await apiCall('/admin/delete-user', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });

      if (response.success) {
        showToast('User deleted successfully', 'success');
        categoryData.admin = null;
        await loadCategoryData('admin');
      }
    } catch (error) {
      console.error('Error deleting user:', error);
      const errorMsg =
        error.data?.error || error.message || 'Failed to delete user';
      showToast(errorMsg, 'error');
    }
  }

  return {
    handleGrantAdmin,
    handleRevokeAdmin,
    handleViewUserLists,
    handleDeleteUser,
  };
}
