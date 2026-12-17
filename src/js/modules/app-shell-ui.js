/**
 * App shell UI helpers.
 *
 * Keeps lightweight DOM updates out of app.js orchestration.
 */

export function createAppShellUi(deps = {}) {
  const doc = deps.doc || (typeof document !== 'undefined' ? document : null);

  function showLoadingSpinner(container) {
    container.replaceChildren();
    const spinner = doc.createElement('div');
    spinner.className = 'text-center text-faint mt-20 px-4';
    spinner.innerHTML = `
      <i class="fas fa-spinner fa-spin text-4xl text-ornament"></i>
      <p class="text-sm mt-4">Loading...</p>
    `;
    container.appendChild(spinner);
  }

  function updateHeaderTitle(listName, { readOnly = false } = {}) {
    const headerAddAlbumBtn = doc?.getElementById('headerAddAlbumBtn');
    const mobileListName = doc?.getElementById('mobileCurrentListName');

    if (listName) {
      if (readOnly) {
        headerAddAlbumBtn?.classList.add('hidden');
        const fab = doc?.getElementById('addAlbumFAB');
        if (fab) fab.style.display = 'none';
      } else if (headerAddAlbumBtn) {
        headerAddAlbumBtn.classList.remove('hidden');
      }

      if (mobileListName) {
        mobileListName.textContent = listName;
        mobileListName.classList.remove('hidden');
      }
      return;
    }

    headerAddAlbumBtn?.classList.add('hidden');
    if (mobileListName) {
      mobileListName.classList.add('hidden');
      mobileListName.textContent = '';
    }
  }

  function isTextTruncated(element) {
    return element.scrollHeight > element.clientHeight;
  }

  return {
    showLoadingSpinner,
    updateHeaderTitle,
    isTextTruncated,
  };
}
