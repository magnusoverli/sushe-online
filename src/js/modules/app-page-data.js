/**
 * Applies the app page's server data (views/spotify-page.ejs page-data
 * block) as the page globals the app reads:
 *
 * - window.currentUser       the signed-in user (patched in place by
 *                            state-events.updateUserPreferences)
 * - window.lastSelectedList  list to restore on load
 * - window.csrfToken         CSRF token (refreshed by app-api-client)
 *
 * This is the only place they are created. main.js imports it first so the
 * values exist before any other module runs.
 */
import { readPageData } from './page-data.js';

export function applyAppPageData(
  win = globalThis.window,
  data = readPageData()
) {
  if (!win) return;
  win.currentUser = data.currentUser ?? null;
  win.lastSelectedList = data.lastSelectedList ?? null;
  win.csrfToken = data.csrfToken ?? '';
}

applyAppPageData();
