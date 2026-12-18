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
    const mobileListName = doc?.getElementById('mobileCurrentListName');

    if (listName) {
      if (readOnly) {
        const fab = doc?.getElementById('addAlbumFAB');
        if (fab) fab.style.display = 'none';
      }

      if (mobileListName) {
        mobileListName.textContent = listName;
        mobileListName.classList.remove('hidden');
      }
      return;
    }

    if (mobileListName) {
      mobileListName.classList.add('hidden');
      mobileListName.textContent = '';
    }
  }

  return {
    showLoadingSpinner,
    updateHeaderTitle,
  };
}
