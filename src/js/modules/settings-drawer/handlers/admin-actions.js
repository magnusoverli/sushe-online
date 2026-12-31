import { createDatabaseRestore } from './admin-restore.js';
import { createTransferProgress } from '../../transfer-progress.js';

export function createSettingsAdminActions(deps = {}) {
  const doc =
    deps.doc || (typeof document !== 'undefined' ? document : undefined);
  const setTimeoutFn = deps.setTimeoutFn || setTimeout;
  const win = deps.win || (typeof window !== 'undefined' ? window : null);
  const fetchImpl =
    deps.fetchImpl ||
    (typeof fetch === 'function' ? (...args) => fetch(...args) : null);

  const {
    showConfirmation,
    apiCall,
    showToast,
    categoryData,
    loadCategoryData,
    createSettingsModalBase,
  } = deps;

  function parseDownloadFilename(contentDisposition) {
    if (!contentDisposition || typeof contentDisposition !== 'string') {
      return 'sushe-db.dump';
    }

    const utf8Match = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i);
    if (utf8Match && utf8Match[1]) {
      try {
        return decodeURIComponent(utf8Match[1]);
      } catch (_error) {
        return utf8Match[1];
      }
    }

    const filenameMatch = contentDisposition.match(/filename="?([^";]+)"?/i);
    if (filenameMatch && filenameMatch[1]) {
      return filenameMatch[1];
    }

    return 'sushe-db.dump';
  }

  function triggerBlobDownload(blob, fileName) {
    if (
      !win ||
      !doc ||
      !win.URL ||
      typeof win.URL.createObjectURL !== 'function'
    ) {
      return false;
    }

    const objectUrl = win.URL.createObjectURL(blob);
    const link = doc.createElement('a');
    link.href = objectUrl;
    link.download = fileName;
    link.style.display = 'none';
    doc.body.appendChild(link);
    link.click();
    doc.body.removeChild(link);
    win.URL.revokeObjectURL(objectUrl);
    return true;
  }

  async function readBackupBlobWithProgress(response, progress) {
    const reader = response?.body?.getReader?.();
    if (!reader) {
      return response.blob();
    }

    const contentLengthHeader = response.headers?.get?.('content-length');
    // Fetch exposes decoded bytes; a compressed Content-Length is not comparable.
    const encoding = response.headers?.get?.('content-encoding');
    const totalBytes =
      !encoding || encoding === 'identity' ? Number(contentLengthHeader) : 0;

    const chunks = [];
    let receivedBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }

        if (!value) {
          continue;
        }

        chunks.push(value);
        receivedBytes += value.byteLength;

        progress.update({ loaded: receivedBytes, total: totalBytes });
      }
    } finally {
      reader.releaseLock();
    }

    return new Blob(chunks, { type: 'application/octet-stream' });
  }

  function isNetworkFetchError(error) {
    const message = error?.message || '';
    return (
      error instanceof TypeError ||
      /failed to fetch|networkerror|err_socket_not_connected/i.test(message)
    );
  }

  async function fetchBackupResponse(progressText) {
    const maxAttempts = 2;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await fetchImpl('/admin/backup', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        });
      } catch (error) {
        const hasAttemptsRemaining = attempt < maxAttempts;
        if (!hasAttemptsRemaining || !isNetworkFetchError(error)) {
          throw error;
        }

        progressText.textContent =
          'Connection interrupted. Retrying backup download...';
        await new Promise((resolve) => setTimeoutFn(resolve, 450));
      }
    }

    throw new Error('Failed to create backup');
  }

  async function handleAdminEventAction(eventId, action, eventData) {
    try {
      const registration = eventData?.event_type === 'account_approval';
      const approve = action === 'approve';
      const verb = approve ? 'Approve' : 'Reject';
      const member = [eventData?.data?.username, eventData?.data?.email]
        .filter(Boolean)
        .join(' · ');
      const confirmed = await showConfirmation(
        registration ? `${verb} user registration` : 'Confirm action',
        registration
          ? `${verb} registration for ${member || 'this user'}?`
          : 'Proceed with this action?',
        registration && !approve
          ? 'This member will be unable to sign in.'
          : null,
        registration ? `${verb} user` : 'Confirm',
        null,
        { destructive: !approve, eyebrow: 'Admin · People and access' }
      );

      if (!confirmed) {
        return;
      }

      const response = await apiCall(
        `/api/admin/events/${eventId}/action/${action}`,
        {
          method: 'POST',
        }
      );

      if (response.success) {
        showToast(
          response.message || 'Action completed successfully',
          'success'
        );
        categoryData.admin = null;
        await loadCategoryData('admin');
      }
    } catch (error) {
      console.error('Error executing event action:', error);
      const errorMsg =
        error.data?.error || error.message || 'Failed to execute action';
      showToast(errorMsg, 'error');
    }
  }

  async function handleDownloadBackup(event) {
    if (event?.preventDefault) {
      event.preventDefault();
    }

    if (!fetchImpl || !win) {
      if (win) {
        win.location.href = '/admin/backup';
      }
      return;
    }

    const { modal, close, open } = createSettingsModalBase({
      id: 'downloadBackupModal',
      eyebrow: 'Admin · Database',
      size: 'sm',
      title: 'Download backup',
      bodyHtml: `
          <p class="settings-description">This dump includes the audio recovery key. Download private recordings separately.</p>
          <div id="downloadBackupProgress" class="mt-2">
            <div class="flex items-center gap-2 text-sm text-gray-400">
              <i id="downloadBackupSpinner" class="fas fa-spinner fa-spin" aria-hidden="true"></i>
              <span id="downloadBackupProgressText">Generating backup...</span>
            </div>
            <progress id="downloadBackupProgressBar" class="transfer-progress" max="100" aria-label="Backup download" aria-describedby="downloadBackupProgressText"></progress>
          </div>
          <div id="downloadBackupError" class="text-danger text-sm mt-3 hidden"></div>`,
      footerHtml:
        '<button id="closeDownloadBackupModalBtn" class="btn-modal-cancel">Close</button>',
      maxWidth: '500px',
      startHidden: true,
    });

    doc.body.appendChild(modal);

    setTimeoutFn(() => open(), 10);

    const closeBtn = modal.querySelector('#closeDownloadBackupModalBtn');
    const spinnerEl = modal.querySelector('#downloadBackupSpinner');
    const progressText = modal.querySelector('#downloadBackupProgressText');
    const errorEl = modal.querySelector('#downloadBackupError');
    const progress = createTransferProgress({
      bar: modal.querySelector('#downloadBackupProgressBar'),
      text: progressText,
      action: 'Downloading backup',
    });

    // The controller handles hide + element removal on close.
    const closeModal = () => close();

    closeBtn?.addEventListener('click', closeModal);
    if (closeBtn) {
      closeBtn.disabled = true;
    }

    try {
      progress.waiting('Generating backup...');

      const response = await fetchBackupResponse(progressText);

      if (response.status === 401) {
        win.location.href = '/login';
        return;
      }

      if (!response.ok) {
        throw new Error('Failed to create backup');
      }

      progressText.textContent = 'Downloading backup...';

      const blob = await readBackupBlobWithProgress(response, progress);
      const contentDisposition = response.headers.get('content-disposition');
      const fileName = parseDownloadFilename(contentDisposition);
      const downloaded = triggerBlobDownload(blob, fileName);

      if (!downloaded) {
        win.location.href = '/admin/backup';
        return;
      }

      progress.complete(
        'Backup transferred to your browser. Check your downloads or choose a save location if prompted.'
      );
      spinnerEl?.remove();
      if (closeBtn) {
        closeBtn.textContent = 'Done';
        closeBtn.disabled = false;
      }
    } catch (error) {
      console.error('Error downloading backup:', error);
      modal
        .querySelector('#downloadBackupProgressBar')
        ?.classList.add('hidden');

      if (isNetworkFetchError(error) && win?.location) {
        progressText.textContent =
          'Connection interrupted. Switching to direct download...';
        if (closeBtn) {
          closeBtn.disabled = false;
        }

        setTimeoutFn(() => {
          closeModal();
          win.location.href = '/admin/backup';
        }, 150);
        return;
      }

      errorEl.textContent = error.message || 'Failed to download backup';
      errorEl.classList.remove('hidden');
      progressText.textContent = 'Backup download failed.';
      spinnerEl?.classList.remove('fa-spinner', 'fa-spin');
      spinnerEl?.classList.add('fa-exclamation-circle', 'text-danger');
      if (closeBtn) {
        closeBtn.disabled = false;
      }
    }
  }

  return {
    handleAdminEventAction,
    handleDownloadBackup,
    handleRestoreDatabase: createDatabaseRestore({
      apiCall,
      createSettingsModalBase,
      doc,
      setTimeoutFn,
      win,
    }),
  };
}
