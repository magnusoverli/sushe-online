/**
 * Settings drawer account/profile actions.
 *
 * Owns account editing, password change, and admin-request flows.
 */

import { getCurrentUser, updateCurrentUser } from '../../app-state.js';

export function createSettingsAccountActions(deps = {}) {
  const doc =
    deps.doc || (typeof document !== 'undefined' ? document : undefined);
  const getUser = deps.getCurrentUser || getCurrentUser;
  const updateUser = deps.updateCurrentUser || updateCurrentUser;
  const setTimeoutFn = deps.setTimeoutFn || setTimeout;

  const {
    categoryData,
    renderCategoryContent,
    showToast,
    showConfirmation,
    apiCall,
    loadCategoryData,
    createSettingsModalBase,
  } = deps;

  function invalid(input, message) {
    const error = doc.getElementById(input.id + 'Error');
    if (!error) return showToast(message, 'error');
    error.textContent = message;
    input.setAttribute('aria-invalid', 'true');
    input.focus();
  }

  function finishEditing(name) {
    const account = categoryData.account;
    if (account) {
      account['editing' + name] = false;
      delete account['temp' + name];
    }
    renderCategoryContent('account');
    const trigger = name === 'Email' ? 'changeEmailBtn' : 'editUsernameBtn';
    doc.getElementById(trigger)?.focus();
  }

  function startEditing(name) {
    const key = name.toLowerCase();
    const account = (categoryData.account ??= {});
    account['editing' + name] = true;
    account['temp' + name] = account[key] || getUser()?.[key] || '';
    renderCategoryContent('account');
    const input = doc.getElementById(key + 'Input');
    input?.focus();
    input?.select();
  }

  async function handleSaveEmail() {
    const input = doc.getElementById('emailInput');
    if (!input) return;

    const newEmail = input.value.trim();

    if (!newEmail) {
      invalid(input, 'Email cannot be empty');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(newEmail)) {
      invalid(input, 'Please enter a valid email address');
      return;
    }

    if (newEmail === (categoryData.account?.email || getUser()?.email)) {
      handleCancelEmail();
      return;
    }

    const confirmed = await showConfirmation(
      'Change Email',
      `Change your email address to ${newEmail}?`,
      'Use this address the next time you sign in.',
      'Change Email',
      null,
      { destructive: false, eyebrow: 'Account' }
    );

    if (!confirmed) return;

    try {
      const response = await apiCall('/settings/update-email', {
        method: 'POST',
        body: JSON.stringify({ email: newEmail }),
      });

      if (response.success) {
        showToast('Email updated successfully', 'success');

        categoryData.account.email = newEmail;
        updateUser({ email: newEmail });
        finishEditing('Email');
      } else {
        invalid(input, response.error || 'Could not save email');
      }
    } catch (error) {
      console.error('Error updating email:', error);
      const errorMsg =
        error.data?.error || error.message || 'Failed to update email';
      invalid(input, errorMsg);
    }
  }

  function handleCancelEmail() {
    finishEditing('Email');
  }

  async function handleChangePassword() {
    // createPasswordModal appends the modal and opens it via the controller.
    const modal = createPasswordModal();

    setTimeoutFn(() => {
      const currentPasswordInput = modal.querySelector('#currentPasswordInput');
      if (currentPasswordInput) {
        currentPasswordInput.focus();
      }
    }, 100);
  }

  async function handleSaveUsername() {
    const input = doc.getElementById('usernameInput');
    if (!input) return;

    const newUsername = input.value.trim();

    if (!newUsername) {
      invalid(input, 'Username cannot be empty');
      return;
    }

    if (newUsername.length < 3 || newUsername.length > 30) {
      invalid(input, 'Username must be 3-30 characters');
      return;
    }

    if (!/^[a-zA-Z0-9_]+$/.test(newUsername)) {
      invalid(
        input,
        'Username can only contain letters, numbers, and underscores'
      );
      return;
    }

    if (
      newUsername === (categoryData.account?.username || getUser()?.username)
    ) {
      handleCancelUsername();
      return;
    }

    try {
      const response = await apiCall('/settings/update-username', {
        method: 'POST',
        body: JSON.stringify({ username: newUsername }),
      });

      if (response.success) {
        showToast('Username updated successfully', 'success');

        categoryData.account.username = newUsername;
        updateUser({ username: newUsername });
        finishEditing('Username');
      } else {
        invalid(input, response.error || 'Could not save username');
      }
    } catch (error) {
      console.error('Error updating username:', error);
      const errorMsg =
        error.data?.error || error.message || 'Failed to update username';
      invalid(input, errorMsg);
    }
  }

  function handleCancelUsername() {
    finishEditing('Username');
  }

  function createPasswordModal() {
    const { modal, close } = createSettingsModalBase({
      id: 'passwordChangeModal',
      appendToBody: true,
      eyebrow: 'Account',
      size: 'sm',
      title: 'Change password',
      bodyHtml: `
          <form id="passwordChangeForm">
            <div class="settings-form-group">
              <label class="settings-label" for="currentPasswordInput">Current Password</label>
              <input type="password" id="currentPasswordInput" autocomplete="current-password" aria-describedby="passwordError" class="settings-input" required />
            </div>
            <div class="settings-form-group">
              <label class="settings-label" for="newPasswordInput">New Password</label>
              <input type="password" id="newPasswordInput" autocomplete="new-password" aria-describedby="passwordError" class="settings-input" required minlength="8" />
              <p class="settings-description">Must be at least 8 characters</p>
            </div>
            <div class="settings-form-group">
              <label class="settings-label" for="confirmPasswordInput">Confirm New Password</label>
              <input type="password" id="confirmPasswordInput" autocomplete="new-password" aria-describedby="passwordError" class="settings-input" required minlength="8" />
            </div>
            <div id="passwordError" role="alert" class="settings-error text-sm mt-2 hidden"></div>
          </form>`,
      footerHtml: `
          <button id="cancelPasswordBtn" class="btn-modal-cancel">Cancel</button>
          <button id="savePasswordBtn" type="submit" form="passwordChangeForm" class="btn-primary">Change password</button>`,
    });

    const cancelBtn = modal.querySelector('#cancelPasswordBtn');
    const form = modal.querySelector('#passwordChangeForm');

    cancelBtn?.addEventListener('click', close);

    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      await handleSavePassword(modal, close);
    });

    return modal;
  }

  async function handleSavePassword(modal, close) {
    const currentPassword = modal.querySelector('#currentPasswordInput').value;
    const newPassword = modal.querySelector('#newPasswordInput').value;
    const confirmPassword = modal.querySelector('#confirmPasswordInput').value;
    const errorEl = modal.querySelector('#passwordError');
    const saveBtn = modal.querySelector('#savePasswordBtn');

    if (saveBtn.disabled) return;
    errorEl.classList.add('hidden');
    errorEl.textContent = '';

    if (!currentPassword || !newPassword || !confirmPassword) {
      errorEl.textContent = 'All fields are required';
      errorEl.classList.remove('hidden');
      return;
    }

    if (newPassword.length < 8) {
      errorEl.textContent = 'New password must be at least 8 characters';
      errorEl.classList.remove('hidden');
      return;
    }

    if (newPassword !== confirmPassword) {
      errorEl.textContent = 'New passwords do not match';
      errorEl.classList.remove('hidden');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = 'Changing...';

    try {
      const response = await apiCall('/settings/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });

      if (response.success) {
        showToast('Password updated successfully', 'success');
        close();
      }
    } catch (error) {
      console.error('Error changing password:', error);
      const errorMsg =
        error.data?.error || error.message || 'Failed to change password';
      errorEl.textContent = errorMsg;
      errorEl.classList.remove('hidden');
      saveBtn.disabled = false;
      saveBtn.textContent = 'Change password';
    }
  }

  async function handleRequestAdmin() {
    const input = doc.getElementById('adminCodeInput');
    if (!input) return;

    const code = input.value.trim().toUpperCase();

    if (!code) {
      invalid(input, 'Please enter an admin code');
      return;
    }

    const btn = doc.getElementById('requestAdminBtn');
    if (!btn) return;

    btn.disabled = true;
    btn.textContent = 'Submitting...';

    try {
      const response = await apiCall('/settings/request-admin', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });

      if (response.success) {
        showToast('Admin access granted!', 'success');

        updateUser({ role: 'admin' });
        deps.onAdminGranted?.();

        categoryData.account = null;
        await loadCategoryData('account');
      }
    } catch (error) {
      console.error('Error requesting admin:', error);
      const errorMsg =
        error.data?.error || error.message || 'Failed to request admin access';
      invalid(input, errorMsg);
      btn.disabled = false;
      btn.textContent = 'Submit';
    }
  }

  return {
    handleEditEmail: () => startEditing('Email'),
    handleSaveEmail,
    handleCancelEmail,
    handleChangePassword,
    handleEditUsername: () => startEditing('Username'),
    handleSaveUsername,
    handleCancelUsername,
    handleRequestAdmin,
  };
}
