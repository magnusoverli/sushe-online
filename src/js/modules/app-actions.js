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

/** Register (or replace) the handler for a named action. */
export function defineAppAction(name, handler) {
  handlers.set(name, handler);
}

/** Load a panel on first use. Share setup across clicks and allow retry on failure. */
export function definePanelAction(name, loadPanel, onError) {
  let pending;
  defineAppAction(name, async () => {
    try {
      pending ??= loadPanel();
      const open = await pending;
      open();
    } catch (error) {
      pending = null;
      onError(error);
    }
  });
}

const HEADER_PANELS = new Map([
  ['#about', APP_ACTIONS.OPEN_ABOUT],
  ['#settings', APP_ACTIONS.OPEN_SETTINGS],
]);

export function openLinkedPanel(win) {
  const action = HEADER_PANELS.get(win.location.hash);
  if (!action) return;
  const { pathname, search } = win.location;
  win.history.replaceState(win.history.state, '', pathname + search);
  runAppAction(action);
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
  function handleClick(event) {
    const element = event.target?.closest?.('[data-app-action]');
    if (!element || !handlers.has(element.dataset.appAction)) return;
    event.preventDefault();
    runAppAction(element.dataset.appAction, event, element);
    if (element.hasAttribute('data-close-mobile-menu')) {
      runAppAction(APP_ACTIONS.TOGGLE_MOBILE_MENU);
    }
  }

  doc.addEventListener('click', handleClick);
  return () => doc.removeEventListener('click', handleClick);
}

/** Test helper: forget all registered actions. */
export function resetAppActions() {
  handlers.clear();
}
