// Access to the user's own SuShe Online server, granted per server instead of
// for every site. The extension asks for it when the user connects.
(function () {
  const AUTH_SCRIPT_ID = 'sushe-auth-listener';
  const AUTH_SCRIPT_FILES = ['extension-constants.js', 'auth-listener.js'];

  function serverUrl(apiUrl) {
    return new URL(globalThis.SharedUtils.normalizeApiUrl(apiUrl));
  }

  /** The permission pattern for a server. Ports are not part of patterns. */
  function serverPattern(apiUrl) {
    const url = serverUrl(apiUrl);
    return `${url.protocol}//${url.hostname}/*`;
  }

  function authPagePatterns(apiUrl) {
    const url = serverUrl(apiUrl);
    const page = `${url.protocol}//${url.hostname}/extension/auth`;
    return [page, `${page}*`];
  }

  /**
   * Ask for access from a click handler. Call it before any await: Chrome only
   * shows the prompt during the click. Resolves true once access is granted.
   */
  function requestServerAccess(apiUrl, permissions = chrome.permissions) {
    try {
      return permissions
        .request({ origins: [serverPattern(apiUrl)] })
        .catch(() => false);
    } catch {
      return Promise.resolve(false);
    }
  }

  function serverHost(apiUrl) {
    return serverUrl(apiUrl).host;
  }

  function accessDeniedMessage(apiUrl) {
    return `The extension needs access to ${serverHost(apiUrl)} to sign in. Try again and choose Allow.`;
  }

  /**
   * Save the server, ask for access and start login, from a click handler.
   * outcome 'started' opened the authorization tab; 'waiting' resolves
   * granted once the user answers Chrome's prompt, and the worker then opens
   * the tab by itself.
   */
  async function signInWithAccess(apiUrl, send) {
    const { ACTIONS } = globalThis.ExtensionConstants;
    // Both start during the click: the prompt can close a popup at once.
    const granted = requestServerAccess(apiUrl);
    const connected = send(ACTIONS.CONNECT, { apiUrl });
    const result = await connected;
    if (!result?.waitingForAccess)
      return { apiUrl: result.apiUrl, outcome: 'started' };
    const allowed = granted.then(async (ok) => {
      // A declined prompt must not leave a login that a later grant resumes.
      if (!ok) await send(ACTIONS.CANCEL_ACCESS_WAIT).catch(() => {});
      return ok;
    });
    return { apiUrl: result.apiUrl, outcome: 'waiting', granted: allowed };
  }

  function createServerAccess({ chrome: chromeApi }) {
    const serialize = globalThis.SharedUtils.createSerialQueue();

    async function has(apiUrl) {
      if (!apiUrl) return false;
      try {
        return await chromeApi.permissions.contains({
          origins: [serverPattern(apiUrl)],
        });
      } catch {
        return false;
      }
    }

    // The authorization page script runs only on the connected server.
    async function syncAuthScript(apiUrl) {
      const registered = await chromeApi.scripting.getRegisteredContentScripts({
        ids: [AUTH_SCRIPT_ID],
      });
      if (registered.length)
        await chromeApi.scripting.unregisterContentScripts({
          ids: [AUTH_SCRIPT_ID],
        });
      if (!(await has(apiUrl))) return false;
      await chromeApi.scripting.registerContentScripts([
        {
          id: AUTH_SCRIPT_ID,
          matches: authPagePatterns(apiUrl),
          js: AUTH_SCRIPT_FILES,
          runAt: 'document_end',
          persistAcrossSessions: true,
        },
      ]);
      return true;
    }

    return {
      has,
      syncAuthScript: (apiUrl) => serialize(() => syncAuthScript(apiUrl)),
    };
  }

  globalThis.ServerAccess = {
    AUTH_SCRIPT_ID,
    serverPattern,
    authPagePatterns,
    serverHost,
    accessDeniedMessage,
    requestServerAccess,
    signInWithAccess,
    createServerAccess,
  };
})();
