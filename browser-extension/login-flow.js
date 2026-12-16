(function () {
  const PENDING_KEY = 'pendingExtensionLogin';
  // A login waiting for the user to allow access to their server.
  const AWAITING_ACCESS_KEY = 'loginAwaitingServerAccess';
  const LOGIN_TTL_MS = 10 * 60 * 1000;
  // Long enough to answer Chrome's prompt, short enough that a later,
  // unrelated grant does not open a login the user already gave up on.
  const ACCESS_WAIT_TTL_MS = 2 * 60 * 1000;
  const VALIDATION_TIMEOUT_MS = 10000;
  // Long enough to read the success message on the authorization page.
  const CLOSE_AFTER_SUCCESS_MS = 4000;

  function createLoginFlow({
    chrome,
    getApiBase,
    fetch = globalThis.SharedUtils.fetchApiWithTimeout,
    saveAuth,
    access,
    setTimer = (callback, ms) => setTimeout(callback, ms),
  }) {
    const serialize = globalThis.SharedUtils.createSerialQueue();
    function loginUrl() {
      return new URL(
        '/extension/auth',
        globalThis.SharedUtils.normalizeApiUrl(getApiBase())
      );
    }

    // The tab the user was on, to return to once authorization succeeds.
    async function activeTabId() {
      try {
        const [tab] = await chrome.tabs.query({
          active: true,
          lastFocusedWindow: true,
        });
        return Number.isInteger(tab?.id) ? tab.id : null;
      } catch {
        return null;
      }
    }

    async function begin() {
      const url = loginUrl();
      if (access && !(await access.syncAuthScript(getApiBase()))) {
        await chrome.storage.session.set({
          [AWAITING_ACCESS_KEY]: {
            origin: url.origin,
            expiresAt: Date.now() + ACCESS_WAIT_TTL_MS,
          },
        });
        return { success: true, waitingForAccess: true };
      }
      await chrome.storage.session.remove(AWAITING_ACCESS_KEY);
      const returnTabId = await activeTabId();
      const tab = await chrome.tabs.create({ url: 'about:blank' });
      await chrome.storage.session.set({
        [PENDING_KEY]: {
          tabId: tab.id,
          returnTabId,
          origin: url.origin,
          expiresAt: Date.now() + LOGIN_TTL_MS,
        },
      });
      try {
        await chrome.tabs.update(tab.id, { url: url.href });
      } catch (error) {
        await chrome.storage.session.remove(PENDING_KEY);
        throw error;
      }
      return { success: true };
    }

    // Continue a login once the user allows access, even if the popup that
    // asked has closed in the meantime.
    async function resumeAfterAccess() {
      const waiting = (await chrome.storage.session.get(AWAITING_ACCESS_KEY))[
        AWAITING_ACCESS_KEY
      ];
      if (
        !waiting ||
        waiting.expiresAt <= Date.now() ||
        waiting.origin !== loginUrl().origin ||
        !(await access?.has(getApiBase()))
      )
        return { success: true, resumed: false };
      await begin();
      return { success: true, resumed: true };
    }

    async function readPending() {
      return (await chrome.storage.session.get(PENDING_KEY))[PENDING_KEY];
    }

    // The login this extension started in exactly this tab, page and server.
    function matchesPending(pending, sender) {
      let url;
      try {
        url = new URL(sender?.url || 'about:blank');
      } catch {
        return false;
      }
      return (
        !!pending &&
        pending.expiresAt > Date.now() &&
        pending.tabId === sender.tab?.id &&
        sender.frameId === 0 &&
        url.origin === pending.origin &&
        url.origin === loginUrl().origin &&
        url.pathname === '/extension/auth'
      );
    }

    /** Lets the authorization page skip its button for our own login tab. */
    async function isPending(sender) {
      try {
        return { pending: matchesPending(await readPending(), sender) };
      } catch {
        return { pending: false };
      }
    }

    // Close the authorization tab and return the user to where they were.
    // Best effort: the user may already have closed or moved either tab.
    function finish(pending) {
      const ignore = (task) =>
        Promise.resolve()
          .then(task)
          .catch(() => {});
      try {
        setTimer(async () => {
          if (Number.isInteger(pending.returnTabId))
            await ignore(() =>
              chrome.tabs.update(pending.returnTabId, { active: true })
            );
          await ignore(() => chrome.tabs.remove(pending.tabId));
        }, CLOSE_AFTER_SUCCESS_MS);
      } catch {
        // No timer: the page's own success message still stands.
      }
    }

    async function complete(message, sender) {
      const pending = await readPending();
      if (!matchesPending(pending, sender)) {
        throw new Error(
          'No matching login request. Start login again from the extension.'
        );
      }
      const url = new URL(sender.url);
      if (
        typeof message.token !== 'string' ||
        !/^[A-Za-z0-9_-]{43}$/.test(message.token)
      ) {
        throw new Error('Invalid login token');
      }
      const expiresAt = Date.parse(message.expiresAt);
      if (!Number.isFinite(expiresAt) || expiresAt <= Date.now())
        throw new Error('Expired login token');
      const response = await fetch(
        new URL('/api/auth/validate-token', url.origin).href,
        {
          headers: { Authorization: `Bearer ${message.token}` },
          credentials: 'omit',
        },
        VALIDATION_TIMEOUT_MS
      );
      if (!response.ok || !(await response.json()).valid) {
        if (response.status >= 500 || response.status === 429)
          throw new Error('Login validation unavailable. Please retry.');
        await chrome.storage.session.remove(PENDING_KEY);
        throw new Error('Login token was rejected');
      }
      // Only successful validation consumes the handshake; network failures can retry.
      if (url.origin !== loginUrl().origin || pending.expiresAt <= Date.now())
        throw new Error('Login request expired or server changed');
      const keys = globalThis.ExtensionConstants.STORAGE_KEYS;
      if (saveAuth) await saveAuth(message.token, expiresAt);
      else
        await chrome.storage.local.set({
          [keys.AUTH_TOKEN]: message.token,
          [keys.TOKEN_EXPIRES_AT]: expiresAt,
        });
      await chrome.storage.session.remove(PENDING_KEY);
      finish(pending);
      return { success: true };
    }
    return {
      isPending: (sender) => isPending(sender),
      begin: () => serialize(begin),
      resumeAfterAccess: () => serialize(resumeAfterAccess),
      cancelAccessWait: () =>
        serialize(async () => {
          await chrome.storage.session.remove(AWAITING_ACCESS_KEY);
          return { success: true };
        }),
      cancel: () =>
        serialize(() =>
          chrome.storage.session.remove([PENDING_KEY, AWAITING_ACCESS_KEY])
        ),
      complete: (message, sender) => serialize(() => complete(message, sender)),
    };
  }
  globalThis.ExtensionLoginFlow = { createLoginFlow };
})();
