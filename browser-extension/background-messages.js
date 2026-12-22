// One authorization and error boundary for all worker messages.
(function () {
  function install({
    chrome,
    state,
    lists,
    presence,
    navigation,
    login,
    access,
    renewal,
    getAuthStatusResponse,
    performLogout,
    createContextMenus,
  }) {
    const { ACTIONS: A } = globalThis.ExtensionConstants;
    function renewInBackground() {
      if (state.get().authToken)
        void renewal
          ?.maybeRenew()
          .catch((error) =>
            console.warn('Token renewal failed:', error.message)
          );
    }
    async function popupState() {
      renewInBackground();
      const { authToken, listsLastFetched } = state.get();
      const result =
        authToken && !listsLastFetched
          ? await lists.refresh()
          : { fromCache: true };
      const snapshot = lists.response({ fromCache: result.fromCache });
      if (authToken && listsLastFetched && snapshot.stale)
        void lists.refresh().catch(console.warn);
      return {
        ...snapshot,
        warning: result.error,
        auth: getAuthStatusResponse(),
      };
    }
    async function updateApiUrl(value) {
      const apiUrl = globalThis.SharedUtils.normalizeApiUrl(value);
      if (apiUrl !== state.get().apiUrl) {
        await login.cancel();
        await state.setApiUrl(apiUrl);
        await access?.syncAuthScript(apiUrl);
      }
      await createContextMenus();
      return { apiUrl };
    }
    const handlers = {
      [A.COMPLETE_LOGIN]: (message, sender) => login.complete(message, sender),
      [A.CHECK_LOGIN_PENDING]: (_message, sender) => login.isPending(sender),
      [A.LOGOUT]: () => performLogout(),
      [A.GET_API_URL]: () => ({ apiUrl: state.get().apiUrl }),
      [A.GET_POPUP_STATE]: popupState,
      [A.REFRESH_LISTS]: async () => {
        const result = await lists.refresh(true);
        return { ...result, success: !result.error };
      },
      [A.RYM_PAGE_LOADED]: () => {
        renewInBackground();
        return state.get().authToken ? lists.refresh() : {};
      },
      [A.UPDATE_API_URL]: (message) => updateApiUrl(message.apiUrl),
      // Saving and starting login in one message: a popup can close as soon
      // as Chrome's access prompt opens, before it could send a second one.
      [A.CONNECT]: async (message) => {
        const { apiUrl } = await updateApiUrl(message.apiUrl);
        return { ...(await login.begin()), apiUrl };
      },
      [A.CANCEL_ACCESS_WAIT]: () => login.cancelAccessWait(),
      [A.GET_ALBUM_PRESENCE]: async (message) => {
        const scope = state.capture();
        const matches = await presence.getPresenceForAlbums(
          Array.isArray(message.albums) ? message.albums.slice(0, 100) : [],
          { forceRefresh: !!message.forceRefresh }
        );
        return {
          matches: scope.isCurrent() ? matches : {},
          apiBase: state.get().apiUrl,
        };
      },
      [A.OPEN_ALBUM_IN_SUSHE]: (message) =>
        navigation.openAlbum(message.listId, message.albumId),
    };
    chrome.runtime.onMessage.addListener((message, sender, respond) => {
      if (
        !globalThis.ExtensionMessagePolicy.isAllowedMessage(
          message,
          sender,
          chrome.runtime
        )
      ) {
        respond({
          success: false,
          error: 'This action is not allowed from this page',
        });
        return false;
      }
      const handler = handlers[message.action];
      if (!handler) return false;
      (async () => {
        try {
          await state.ensureLoaded();
          respond({ success: true, ...(await handler(message, sender)) });
        } catch (error) {
          respond({ success: false, error: error.message });
        }
      })();
      return true;
    });
  }
  globalThis.BackgroundMessages = { install };
})();
