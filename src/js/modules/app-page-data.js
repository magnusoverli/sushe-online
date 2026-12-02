/**
 * Loads the app page's server data (views/spotify-page.ejs page-data block)
 * into the app's state:
 *
 * - current user and last selected list -> app-state.js
 * - CSRF token                          -> csrf-headers.js
 *
 * main.js imports this first so the values exist before any other module
 * runs.
 */
import { setCurrentUser, setLastSelectedList } from './app-state.js';
import { setCsrfToken } from './csrf-headers.js';
import { readPageData } from './page-data.js';

export function applyAppPageData(data = readPageData()) {
  setCurrentUser(data.currentUser ?? null);
  setLastSelectedList(data.lastSelectedList ?? null);
  setCsrfToken(data.csrfToken ?? '');
}

applyAppPageData();
