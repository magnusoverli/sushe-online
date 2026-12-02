/**
 * The app no longer ships a service worker (it was disabled while debugging
 * CSRF issues). Unregister any registration an older build left behind so
 * it can't keep serving stale responses.
 */
export function unregisterServiceWorkers(nav = globalThis.navigator) {
  if (!nav || !('serviceWorker' in nav)) return;
  nav.serviceWorker.getRegistrations().then((registrations) => {
    for (const registration of registrations) {
      registration.unregister();
      console.log('SW unregistered');
    }
  });
}
