/**
 * Album of the Year view: a revealed aggregate list shown read-only in the
 * main panel, under the same list head as the user's own lists. Like a
 * release month, it is a sidebar selection only and never has a list ID.
 */
import { createGothicListHead } from './album-display/gothic-list-head.js';
import { renderAggregateList } from '../aggregate-list/cards.js';
import { mountAggregateList } from '../aggregate-list/contributor-filter.js';
import { isGothicUi } from '../utils/ui-variant.js';
import { isMobileViewport, onViewportChange } from '../utils/viewport.js';
import { AOTY_TITLE } from './aoty-actions.js';

export { AOTY_TITLE };

/** Eyebrow details: how many lists were counted. */
export function aotyEyebrowDetails(data = {}) {
  const lists = Number(data.participantCount) || 0;
  return lists ? [`${lists} ${lists === 1 ? 'list' : 'lists'}`] : [];
}

/**
 * Render one year's list into the container.
 *
 * @param {HTMLElement} container - #albumContainer
 * @param {number} year
 * @param {{ albums?: Array, participantCount?: number }} data
 * @param {{ doc: Document, gothic: boolean, mobile?: boolean, showMenu?: Function }} options
 */
export function renderAotyView(
  container,
  year,
  data,
  { doc, gothic, mobile = false, showMenu }
) {
  const albums = Array.isArray(data?.albums) ? data.albums : [];
  // The Gothic rules match rows inside a .g-aoty ancestor, as on the page.
  const view = doc.createElement('div');
  view.className = `aoty-view${gothic ? ' g-aoty' : ''}`;
  view.dataset.readOnly = 'true';
  const body = doc.createElement('div');
  body.className = `aoty-list${gothic ? '' : ' space-y-4 p-4'}`;
  view.appendChild(body);
  container.replaceChildren(view);

  // The list head is desktop-only, as for the user's own lists; the mobile
  // header carries the title.
  if (gothic && !mobile) {
    container.prepend(
      createGothicListHead({
        doc,
        meta: {
          name: AOTY_TITLE,
          year,
          details: aotyEyebrowDetails(data),
          count: albums.length,
          canMenu: !!showMenu,
          canAdd: false,
        },
        onMenu: (x, y) => showMenu(year, x, y),
      })
    );
  }
  if (gothic) {
    mountAggregateList(
      body,
      { albums },
      { win: doc.defaultView, useUrl: false }
    );
  } else {
    renderAggregateList(body, { albums });
  }
}

/**
 * @param {Object} deps
 * @param {Function} deps.apiCall
 * @param {Function} deps.enterView - Leave the current view and show `title`
 * @param {Function} deps.onActiveChange - Refresh the sidebar's active state
 * @param {Function} [deps.showMenu] - Open the same menu as the sidebar
 * @param {Function} [deps.showToast]
 * @param {Document} [deps.doc]
 */
export function createAotyView(deps = {}) {
  const doc = deps.doc || (typeof document !== 'undefined' ? document : null);
  const { apiCall, enterView, onActiveChange, showToast } = deps;
  let activeYear = null;
  let activeData = null;
  let controller = null;

  function render() {
    const container = doc?.getElementById('albumContainer');
    if (!container || activeYear === null || !activeData) return;
    renderAotyView(container, activeYear, activeData, {
      doc,
      gothic: isGothicUi(doc),
      mobile: isMobileViewport(doc.defaultView),
      showMenu: deps.showMenu,
    });
  }

  // Crossing the desktop breakpoint adds or drops the list head.
  if (doc) onViewportChange(render);

  function getActiveYear() {
    return activeYear;
  }

  function clearSelection() {
    if (activeYear === null) return;
    controller?.abort();
    controller = null;
    activeYear = null;
    activeData = null;
    onActiveChange?.();
  }

  async function select(year) {
    controller?.abort();
    const request = new AbortController();
    controller = request;
    enterView(`${AOTY_TITLE} ${year}`);
    activeYear = year;
    activeData = null;
    onActiveChange?.();

    const container = doc?.getElementById('albumContainer');
    try {
      const response = await apiCall(`/api/aggregate-list/${year}`, {
        signal: request.signal,
      });
      if (request.signal.aborted || activeYear !== year) return;
      activeData = response?.data || {};
      render();
    } catch (error) {
      if (error?.name === 'AbortError' || request.signal.aborted) return;
      if (container && activeYear === year) {
        const message = doc.createElement('p');
        message.className = 'text-center text-gray-400 mt-20 px-4';
        message.textContent = 'Could not load this Album of the Year list.';
        container.replaceChildren(message);
      }
      showToast?.('Error loading Album of the Year', 'error');
    }
  }

  return { clearSelection, getActiveYear, select };
}
