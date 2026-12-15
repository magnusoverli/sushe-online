// Keeps an extension in regular use signed in: when its token nears expiry,
// the server slides the expiry forward. The token itself never changes.
(function () {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const RENEW_WITHIN_MS = 30 * DAY_MS;
  const RETRY_AFTER_MS = 6 * 60 * 60 * 1000;
  const REQUEST_TIMEOUT_MS = 10000;
  const ATTEMPT_KEY = 'tokenRenewalAttemptedAt';

  function createTokenRenewal({ chrome, state, now = () => Date.now() }) {
    const { API } = globalThis.ExtensionConstants;
    let inFlight = null;

    function isDue(account) {
      return (
        !!account?.authToken &&
        Number.isFinite(account.tokenExpiresAt) &&
        account.tokenExpiresAt - now() <= RENEW_WITHIN_MS
      );
    }

    async function recentlyAttempted() {
      const stored = await chrome.storage.session.get(ATTEMPT_KEY);
      return now() - (stored[ATTEMPT_KEY] || 0) < RETRY_AFTER_MS;
    }

    async function renew() {
      if (!isDue(await state.ensureLoaded()) || (await recentlyAttempted()))
        return false;
      await chrome.storage.session.set({ [ATTEMPT_KEY]: now() });
      const scope = state.capture();
      const response = await scope.request(
        `${scope.apiBase}${API.EXTEND_TOKEN}`,
        { method: 'POST' },
        REQUEST_TIMEOUT_MS
      );
      // An older server or a dead token: the normal expiry flow takes over.
      if (!response.ok) return false;
      const { expiresAt } = await response.json();
      return state.extendExpiry(scope, Date.parse(expiresAt));
    }

    /** Renew when due; safe to call on every popup open or RYM page load. */
    function maybeRenew() {
      if (!inFlight)
        inFlight = renew().finally(() => {
          inFlight = null;
        });
      return inFlight;
    }

    return { maybeRenew };
  }

  globalThis.TokenRenewal = { createTokenRenewal, RENEW_WITHIN_MS };
})();
