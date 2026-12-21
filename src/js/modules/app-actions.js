/**
 * Named app-wide actions (open settings, open about, toggle the mobile
 * drawer, create list, ...).
 *
 * - Server-rendered markup triggers them declaratively with
 *   data-app-action="<name>" (add data-close-mobile-menu to also close the
 *   mobile drawer afterwards) instead of inline onclick handlers.
 * - Lazily loaded modules trigger them with runAppAction(name) instead of
 *   reaching for window globals or importing app.js.
 */

export const APP_ACTIONS = Object.freeze({
  OPEN_SETTINGS: 'open-settings',
  OPEN_ABOUT: 'open-about',
  OPEN_ADD_ALBUM: 'open-add-album',
  TOGGLE_MOBILE_MENU: 'toggle-mobile-menu',
  CREATE_LIST: 'create-list',
  CREATE_COLLECTION: 'create-collection',
  IMPORT_LIST: 'import-list',
  SHOW_IMPORT_CONFLICT: 'show-import-conflict',
});

const handlers = new Map();
let panelGeneration = 0;

/** Lazy imports can finish out of order. Only the latest choice may open. */
export function beginPanelRequest() {
  const generation = ++panelGeneration;
  return () => generation === panelGeneration;
}

/** Register (or replace) the handler for a named action. */
export function defineAppAction(name, handler) {
  handlers.set(name, handler);
}

/** Load a panel on first use. Share setup across clicks and allow retry on failure. */
export function definePanelAction(name, loadPanel, onError) {
  let pending;
  defineAppAction(name, async (...args) => {
    const isCurrent = beginPanelRequest();
    try {
      pending ??= loadPanel();
      const open = await pending;
      if (isCurrent()) open(...args);
    } catch (error) {
      pending = null;
      if (isCurrent()) onError(error);
    }
  });
}

const HEADER_PANELS = new Map([
  ['#about', APP_ACTIONS.OPEN_ABOUT],
  ['#settings', APP_ACTIONS.OPEN_SETTINGS],
  ['#music-services', APP_ACTIONS.OPEN_SETTINGS],
]);

export function openLinkedPanel(win) {
  const { hash } = win.location;
  const action = HEADER_PANELS.get(hash);
  if (!action) return;
  const { pathname, search } = win.location;
  win.history.replaceState(win.history.state, '', pathname + search);
  if (hash === '#music-services') runAppAction(action, 'integrations');
  else runAppAction(action);
}

/** True once something has registered a handler for the action. */
export function hasAppAction(name) {
  return handlers.has(name);
}

/** Run a named action; a no-op when nothing handles it (yet). */
export function runAppAction(name, ...args) {
  return handlers.get(name)?.(...args);
}

/**
 * Route clicks on [data-app-action] elements to their actions.
 * @param {Document} [doc]
 * @returns {() => void} uninstall
 */
export function installAppActionDelegation(doc = globalThis.document) {
  // Search and list menus can supersede a pending panel without dispatching
  // an app action. Capture the click before a menu stops propagation.
  function handleHeaderClick(event) {
    if (event.target?.closest?.('header button, header input')) {
      panelGeneration++;
    }
  }

  function handleClick(event) {
    const element = event.target?.closest?.('[data-app-action]');
    if (!element || !handlers.has(element.dataset.appAction)) return;
    event.preventDefault();
    runAppAction(element.dataset.appAction, event, element);
    if (element.hasAttribute('data-close-mobile-menu')) {
      runAppAction(APP_ACTIONS.TOGGLE_MOBILE_MENU);
    }
  }

  doc.addEventListener('click', handleHeaderClick, true);
  doc.addEventListener('click', handleClick);
  return () => {
    doc.removeEventListener('click', handleHeaderClick, true);
    doc.removeEventListener('click', handleClick);
  };
}

/** Test helper: forget all registered actions. */
export function resetAppActions() {
  panelGeneration++;
  handlers.clear();
}
