import { createTransferProgress, MEBIBYTE } from '../../transfer-progress.js';
import { bindFilePicker, renderFilePicker } from '../file-picker.js';

const MAX_BACKUP_MIB = 256;

function backupError(files) {
  if (files.length > 1) return 'Choose just one backup file.';
  const file = files[0];
  if (!file) return 'Please select a backup file';
  if (!file.name.endsWith('.dump')) return 'Please select a valid .dump file';
  if (file.size === 0) return 'This file is empty. Choose a different backup.';
  if (file.size > MAX_BACKUP_MIB * MEBIBYTE)
    return `Choose a backup up to ${MAX_BACKUP_MIB} MiB.`;
  return '';
}

export function createDatabaseRestore({
  apiCall,
  createSettingsModalBase,
  doc,
  setTimeoutFn,
  win,
}) {
  function mapRestoreErrorMessage(error) {
    switch (error?.code) {
      case 'RESTORE_NO_FILE_UPLOADED':
        return 'No backup file was uploaded. Please choose a .dump file and try again.';
      case 'RESTORE_INVALID_DUMP':
        return 'Invalid backup file. Please select a PostgreSQL custom dump (.dump).';
      case 'RESTORE_FILE_TOO_LARGE':
        return 'Backup file is too large for restore. Try a smaller dump or increase restore limits.';
      case 'RESTORE_PRECHECK_FAILED':
        return 'Backup validation failed before restore. Please verify the dump was created correctly.';
      case 'RESTORE_TOOL_NOT_FOUND':
        return 'Restore tools are not available on the server. Contact an administrator.';
      case 'RESTORE_TIMEOUT':
        return 'Database restore timed out. Please try again with a smaller backup.';
      case 'RESTORE_PROCESS_FAILED':
        return 'Restore failed while applying the backup. Check server logs for details.';
      case 'RESTORE_ROLLED_BACK':
        return 'Restore failed. The original database is back online.';
      case 'RESTORE_UPLOAD_FAILED':
        return 'Upload failed before restore started. Please try again.';
      case 'RESTORE_IN_PROGRESS':
        return 'Another restore is already running. Wait for it to finish and try again.';
      case 'RESTORE_OPERATION_NOT_FOUND':
        return 'Could not find restore status. The server may have restarted already.';
      default:
        return error?.message || 'Failed to restore database';
    }
  }

  function mapRestoreStatusMessage(status) {
    switch (status) {
      case 'received':
        return 'Backup uploaded. Preparing restore...';
      case 'validating':
        return 'Validating backup...';
      case 'preflight':
        return 'Validating backup...';
      case 'dropping':
        return 'Preparing restore...';
      case 'restoring':
      case 'staging':
        return 'Restoring data...';
      case 'verifying':
        return 'Checking the restored database...';
      case 'quiescing':
        return 'Pausing the app for the database switch...';
      case 'switching':
        return 'Switching to the restored database...';
      case 'verifying-live':
        return 'Checking the restarted app...';
      case 'recovery-required':
        return 'Retrying recovery of the original database...';
      case 'finalizing':
        return 'Restore completed successfully.';
      case 'logout_pending':
        return 'You will be logged out shortly...';
      case 'restarting':
        return 'Server is restarting...';
      case 'completed':
        return 'Done - refreshing...';
      case 'failed':
        return 'Restore failed.';
      default:
        return 'Restore in progress...';
    }
  }

  async function waitForRestoreStatus(restoreId, progressText) {
    const maxAttempts = 5400;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const status = await apiCall(
          `/admin/restore/${encodeURIComponent(restoreId)}/status`
        );

        if (!status) {
          throw new Error('Restore status is unavailable');
        }

        if (status?.status) {
          progressText.textContent = mapRestoreStatusMessage(status.status);
        }

        if (status?.status === 'failed') {
          const restoreError = new Error(
            status.errorMessage || 'Restore failed on server'
          );
          restoreError.code = status.errorCode || 'RESTORE_PROCESS_FAILED';
          throw restoreError;
        }

        if (status?.status === 'completed') {
          return;
        }
      } catch (error) {
        if (!error?.code && (!error?.status || error.status >= 500)) {
          progressText.textContent = 'Waiting for recovery status...';
        } else {
          throw error;
        }
      }

      await new Promise((resolve) => setTimeoutFn(resolve, 500));
    }
    throw new Error(
      'Recovery is still running. Check restore status before starting another restore.'
    );
  }

  function scheduleRestoreLogoutFallback(progressText) {
    if (!win || !win.location) {
      return;
    }

    const restoreLogoutFallbackDelayMs = 6500;
    setTimeoutFn(() => {
      const href =
        typeof win.location.href === 'string' ? win.location.href : '';
      if (href.includes('/login') || href.includes('/logout')) {
        return;
      }

      progressText.textContent = 'Logging out...';
      win.location.href = '/logout';
    }, restoreLogoutFallbackDelayMs);
  }

  function createRestoreModal() {
    const { modal, close, open } = createSettingsModalBase({
      id: 'restoreDatabaseModal',
      eyebrow: 'Admin · Database',
      title: 'Restore database',
      bodyHtml: `
          <div class="settings-restore-warning">
            <h4>Replace the database</h4>
            <p>This signs everyone out and replaces the current data. The original database is kept for rollback. The app restarts and runs health checks automatically.</p>
          </div>
          <form id="restoreDatabaseForm">
            ${renderFilePicker({
              id: 'backupFileInput',
              label: 'PostgreSQL backup',
              accept: '.dump',
              hint: `.dump · Up to ${MAX_BACKUP_MIB} MiB`,
            })}
            <div id="restoreError" role="alert" class="settings-error mt-2 hidden"></div>
            <p class="settings-description">Only use a trusted backup. Audio files stay in place. Check audio integrity after signing back in.</p>
            <p id="restoreTarget" class="settings-description" role="status"></p>
            <div id="restoreProgress" class="hidden mt-4">
              <div class="flex items-center gap-2 text-sm text-gray-400">
                <i class="fas fa-spinner fa-spin"></i>
                <span id="restoreProgressText">Uploading backup...</span>
              </div>
              <progress id="restoreProgressBar" class="transfer-progress" max="100" aria-label="Backup upload" aria-describedby="restoreProgressText"></progress>
            </div>
          </form>`,
      footerHtml: `
          <button id="cancelRestoreBtn" class="btn-modal-cancel">Cancel</button>
          <button id="confirmRestoreBtn" class="btn-danger" disabled>Restore database</button>`,
      maxWidth: '500px',
      startHidden: true,
    });

    bindRestoreControls(modal, close);
    return { modal, open };
  }

  function bindRestoreControls(modal, close) {
    const cancelBtn = modal.querySelector('#cancelRestoreBtn');
    const confirmBtn = modal.querySelector('#confirmRestoreBtn');
    const form = modal.querySelector('#restoreDatabaseForm');
    const fileInput = modal.querySelector('#backupFileInput');
    const errorEl = modal.querySelector('#restoreError');

    cancelBtn?.addEventListener('click', close);

    fileInput.setAttribute('aria-errormessage', errorEl.id);
    bindFilePicker(fileInput, (files) => {
      const error = files.length ? backupError(files) : '';
      confirmBtn.disabled = !files.length || Boolean(error);
      fileInput.setAttribute('aria-invalid', String(Boolean(error)));
      errorEl.textContent = error;
      errorEl.classList.toggle('hidden', !error);
      modal.querySelector('#restoreTarget').textContent = confirmBtn.disabled
        ? ''
        : `Restore on ${win.location.host}. Closing this dialog will not cancel a running restore.`;
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      await handleConfirmRestore(modal);
    });

    confirmBtn.addEventListener('click', async () => {
      await handleConfirmRestore(modal);
    });
  }

  async function handleConfirmRestore(modal) {
    const fileInput = modal.querySelector('#backupFileInput');
    const errorEl = modal.querySelector('#restoreError');
    const progressEl = modal.querySelector('#restoreProgress');
    const progressText = modal.querySelector('#restoreProgressText');
    const confirmBtn = modal.querySelector('#confirmRestoreBtn');

    if (confirmBtn.disabled) return;

    const error = backupError(fileInput.files);
    if (error) {
      errorEl.textContent = error;
      errorEl.classList.remove('hidden');
      return;
    }

    errorEl.classList.add('hidden');
    progressEl.classList.remove('hidden');
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Restoring...';
    fileInput.disabled = true;
    const progressBar = modal.querySelector('#restoreProgressBar');
    progressBar?.classList.remove('hidden');
    const progress = createTransferProgress({
      bar: progressBar,
      text: progressText,
      action: 'Uploading backup',
    });

    try {
      const formData = new FormData();
      formData.append('backup', fileInput.files[0]);

      progress.waiting('Uploading backup...');

      const result = await apiCall('/admin/restore', {
        method: 'POST',
        body: formData,
        onUploadProgress: (event) => {
          if (event.complete) {
            progress.complete('Upload sent—waiting for server confirmation...');
          } else {
            progress.update(event);
          }
        },
      });

      progressBar?.classList.add('hidden');
      if (result?.restoreId) {
        await waitForRestoreStatus(result.restoreId, progressText);
      }

      scheduleRestoreLogoutFallback(progressText);
    } catch (error) {
      console.error('Error restoring database:', error);
      errorEl.textContent = mapRestoreErrorMessage(error);
      if (error instanceof TypeError || error?.name === 'TimeoutError')
        errorEl.textContent += ' Check restore status before retrying.';
      errorEl.classList.remove('hidden');
      progressEl.classList.add('hidden');
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Restore database';
      fileInput.disabled = false;
    }
  }

  return function handleRestoreDatabase() {
    const { modal, open } = createRestoreModal();
    doc.body.appendChild(modal);

    // Open on the next tick so the entrance transition fires after the element
    // is in the DOM.
    setTimeoutFn(() => open(), 10);
  };
}
