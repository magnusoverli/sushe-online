/**
 * The app's only window globals: the integration API used by the SuShe
 * browser extension (browser-extension/sushe-tab-navigation.js), which runs
 * in the page to open a list or album in an already-open SuShe tab.
 *
 * - window.SuSheAppNavigation.openAlbum({ listId, albumId, ... })
 * - window.selectList(listId)            (fallback for older builds)
 * - window.currentListId                 (read to confirm the switch)
 *
 * Everything else in the app communicates through ES module imports,
 * app-state.js and app-actions.js — don't add new globals here.
 */

export function registerAppWindowGlobals(deps = {}) {
  const win = deps.win || (typeof window !== 'undefined' ? window : null);
  if (!win) return;

  const { selectList, openAlbum, getCurrentListId, setCurrentListId } = deps;

  win.SuSheAppNavigation = {
    ...win.SuSheAppNavigation,
    openAlbum,
  };
  win.selectList = selectList;
  Object.defineProperty(win, 'currentListId', {
    get: () => getCurrentListId(),
    set: (listId) => {
      setCurrentListId(listId);
    },
    configurable: true,
  });
}
