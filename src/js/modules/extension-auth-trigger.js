/**
 * Starts extension authorization on /extension/auth (views/extension-auth.ejs).
 */

/**
 * Authorize once, by click or automatically when the extension reports that
 * it opened this tab for its own login (the user already chose to connect).
 */
export function setupAuthorization(start, doc = document, win = window) {
  let running = null;
  let autoStarted = false;
  // One authorization at a time: a click just before the extension's
  // signal must not mint a second token.
  const run = () => {
    if (!running)
      running = Promise.resolve()
        .then(start)
        .finally(() => {
          running = null;
        });
    return running;
  };
  const autoStart = () => {
    if (autoStarted) return;
    autoStarted = true;
    run();
  };
  doc.getElementById('authorizeBtn')?.addEventListener('click', run);
  win.addEventListener('sushe-auth-pending', autoStart);
  if (doc.documentElement.dataset.susheExtensionLogin === 'pending')
    autoStart();
}
