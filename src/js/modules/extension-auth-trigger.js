/**
 * Starts extension authorization on /extension/auth (views/extension-auth.ejs).
 */

/**
 * Authorize once, by click or automatically when the extension reports that
 * it opened this tab for its own login (the user already chose to connect).
 */
export function setupAuthorization(start, doc = document, win = window) {
  let autoStarted = false;
  const autoStart = () => {
    if (autoStarted) return;
    autoStarted = true;
    start();
  };
  doc.getElementById('authorizeBtn')?.addEventListener('click', start);
  win.addEventListener('sushe-auth-pending', autoStart);
  if (doc.documentElement.dataset.susheExtensionLogin === 'pending')
    autoStart();
}
