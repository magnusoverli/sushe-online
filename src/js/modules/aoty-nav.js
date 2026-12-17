/**
 * Sidebar "Album of the Year" section: one read-only entry per year whose
 * aggregate list has been revealed. Sits above "User lists" on desktop and
 * in the mobile drawer, and is left out while no year is revealed.
 */

const DIAMOND_ICON =
  '<svg class="aoty-root-mark mr-1.5 shrink-0" aria-hidden="true" focusable="false" width="12" height="12" viewBox="0 0 12 12"><path d="M6 0.8L11.2 6L6 11.2L0.8 6Z" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M6 3.6L8.4 6L6 8.4L3.6 6Z" fill="currentColor"/></svg>';

function albumCountLabel(count) {
  return `${count} ${count === 1 ? 'album' : 'albums'}`;
}

/**
 * @param {{ expanded: boolean, years: Array<{year: number, totalAlbums: number}>, activeYear: number|null, isMobile?: boolean }} state
 * @returns {string} The section markup, or '' when no year is revealed.
 */
export function renderAotyRootHtml({
  expanded,
  years,
  activeYear,
  isMobile = false,
}) {
  if (!years.length) return '';
  const contentId = `${isMobile ? 'mobile-aoty' : 'aoty'}-root-content`;
  const chevron = expanded ? 'fa-chevron-down' : 'fa-chevron-right';
  const items = expanded
    ? years
        .map(({ year, totalAlbums }) => {
          const active = activeYear === year;
          return `<li${isMobile ? ' class="sidebar-leaf-row flex items-center"' : ''}>
            <button type="button" data-aoty-year="${year}" class="aoty-year-btn sidebar-leaf ${isMobile ? 'flex-1' : 'w-full'} text-gray-300${active ? ' active' : ''}"${active ? ' aria-current="page"' : ''} title="Album of the Year ${year}">
              <span class="sidebar-label">${year}</span>
              <span class="sidebar-count" title="${albumCountLabel(totalAlbums)}">${totalAlbums}</span>
            </button>
            ${
              isMobile
                ? `<button type="button" data-aoty-menu="${year}" class="sidebar-menu-trigger no-drag" aria-label="List options for Album of the Year ${year}">
              <i class="fas fa-ellipsis-v" aria-hidden="true"></i>
            </button>`
                : ''
            }
          </li>`;
        })
        .join('')
    : '';

  return `<div class="aoty-root sidebar-section-divider" data-aoty-root>
    <button type="button" data-aoty-root-toggle class="sidebar-group-header text-white" aria-expanded="${expanded}"${expanded ? ` aria-controls="${contentId}"` : ''}>
      <i class="fas ${chevron} fa-fw mr-1.5 text-xs" aria-hidden="true"></i>
      ${DIAMOND_ICON}
      <span class="sidebar-label">Album of the Year</span>
    </button>
    ${expanded ? `<ul id="${contentId}" class="sidebar-nested">${items}</ul>` : ''}
  </div>`;
}

/**
 * @param {Object} deps
 * @param {Function} deps.apiCall
 * @param {Function} deps.getCurrentUser
 * @param {Function} deps.getActiveYear - The AOTY year shown, or null
 * @param {Function} deps.selectYear - Show a year's Album of the Year
 * @param {Function} [deps.showMenu] - Open the desktop list menu for a year
 * @param {Function} [deps.showMobileMenu] - Open the mobile list sheet for a year
 * @param {Function} [deps.toggleMobileLists]
 * @param {Storage} [deps.storage]
 * @param {Document} [deps.doc]
 */
export function createAotyNav(deps = {}) {
  const doc = deps.doc || (typeof document !== 'undefined' ? document : null);
  const storage =
    deps.storage ||
    (typeof localStorage !== 'undefined' ? localStorage : undefined);
  const {
    apiCall,
    getCurrentUser = () => ({}),
    getActiveYear = () => null,
    selectYear,
  } = deps;

  let years = [];
  let loadPromise = null;
  let loaded = false;

  function storageKey() {
    const user = getCurrentUser() || {};
    return `aotyRootExpanded:${user._id || user.username || 'anonymous'}`;
  }

  // Open by default: the section holds only a handful of years.
  function isExpanded() {
    try {
      return storage?.getItem(storageKey()) !== 'false';
    } catch (_error) {
      return true;
    }
  }

  function setExpanded(expanded) {
    try {
      storage?.setItem(storageKey(), String(expanded));
    } catch (_error) {
      // Expansion persistence is optional.
    }
  }

  function shells() {
    return doc ? doc.querySelectorAll('[data-aoty-root-shell]') : [];
  }

  function renderRoot(root) {
    root.innerHTML = renderAotyRootHtml({
      expanded: isExpanded(),
      years,
      activeYear: getActiveYear(),
      isMobile: root.dataset.mobile === 'true',
    });
  }

  function renderAll() {
    for (const root of shells()) renderRoot(root);
  }

  async function fetchYears() {
    try {
      const response = await apiCall('/api/revealed-years');
      years = Array.isArray(response?.years)
        ? response.years.filter(
            ({ year, totalAlbums }) =>
              Number.isInteger(year) && Number.isInteger(totalAlbums)
          )
        : [];
      loaded = true;
      renderAll();
    } catch (error) {
      // Without the years the section stays hidden; the next render retries.
      console.warn('Could not load Album of the Year years:', error);
    } finally {
      loadPromise = null;
    }
  }

  function load() {
    if (typeof apiCall !== 'function') return Promise.resolve();
    if (!loaded && !loadPromise) loadPromise = fetchYears();
    return loadPromise || Promise.resolve();
  }

  function handleClick(event, root) {
    const menu = event.target.closest('[data-aoty-menu]');
    if (menu) {
      event.stopPropagation();
      deps.showMobileMenu?.(Number(menu.dataset.aotyMenu));
      return;
    }
    if (event.target.closest('[data-aoty-root-toggle]')) {
      setExpanded(!isExpanded());
      renderAll();
      return;
    }
    const button = event.target.closest('[data-aoty-year]');
    if (!button) return;
    const year = Number(button.dataset.aotyYear);
    if (getActiveYear() !== year) selectYear(year);
    if (root.dataset.mobile === 'true') deps.toggleMobileLists?.();
  }

  function handleContextMenu(event) {
    const button = event.target.closest('[data-aoty-year]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    deps.showMenu?.(
      Number(button.dataset.aotyYear),
      event.clientX,
      event.clientY
    );
  }

  function appendRoot(container, isMobile = false) {
    if (!doc) return;
    const root = doc.createElement('div');
    root.className = 'aoty-root-shell';
    root.setAttribute('data-aoty-root-shell', '');
    root.dataset.mobile = String(isMobile);
    renderRoot(root);
    root.addEventListener('click', (event) => handleClick(event, root));
    if (!isMobile) root.addEventListener('contextmenu', handleContextMenu);
    container.appendChild(root);
    if (!loaded) void load();
  }

  function updateActiveState(container, activeYear = getActiveYear()) {
    container?.querySelectorAll('[data-aoty-year]').forEach((button) => {
      const active = Number(button.dataset.aotyYear) === activeYear;
      button.classList.toggle('active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
  }

  /** Reload the years, e.g. after an admin reveals a year. */
  function refresh() {
    loaded = false;
    return load();
  }

  return {
    appendRoot,
    updateActiveState,
    refresh,
    setExpanded,
    getYears: () => years,
  };
}
