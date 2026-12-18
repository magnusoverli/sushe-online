/**
 * App API client wrapper for authenticated JSON requests.
 */
import {
  getItemListId,
  getListRevision,
  rememberListItems,
  rememberListRevision,
} from './list-revisions.js';
import { enqueueListWrite } from './list-write-queue.js';
import { createKeyedTaskQueue } from '../utils/keyed-task-queue.js';
const enqueueMetadata = createKeyedTaskQueue();
import { hasUnsavedLists, protectUnsavedLists } from './unsaved-lists.js';
import { requestWithUploadProgress } from './upload-request.js';
import {
  getCsrfToken as getPageCsrfToken,
  setCsrfToken as setPageCsrfToken,
} from './csrf-headers.js';

function sessionExpiredError() {
  return Object.assign(
    new Error(
      'Your session expired. Sign in in another tab, then retry to keep your edits.'
    ),
    { code: 'SESSION_EXPIRED' }
  );
}

export function createAppApiClient(deps = {}) {
  const {
    getRealtimeSyncModuleInstance,
    fetchImpl = fetch,
    uploadImpl = requestWithUploadProgress,
    win = typeof window !== 'undefined' ? window : null,
    getCsrfToken = getPageCsrfToken,
    setCsrfToken = setPageCsrfToken,
    FormDataCtor = typeof FormData !== 'undefined' ? FormData : null,
    logger = console,
  } = deps;
  protectUnsavedLists(win);

  function redirectToLogin() {
    if (hasUnsavedLists()) return;
    if (win) {
      win.location.href = '/login';
    }
  }

  function isLoginRedirectResponse(response) {
    if (!response?.redirected || typeof response.url !== 'string') {
      return false;
    }

    try {
      const baseUrl = win?.location?.href || 'http://localhost';
      return new URL(response.url, baseUrl).pathname === '/login';
    } catch (_error) {
      return response.url.includes('/login');
    }
  }

  async function readJsonResponse(response) {
    if (isLoginRedirectResponse(response)) {
      redirectToLogin();
      throw sessionExpiredError();
    }

    // Stop-sharing (and other bodyless DELETE endpoints) succeeds with 204.
    // Attempting response.json() would turn that success into a client error.
    if (response.status === 204) return null;

    const contentType = response.headers?.get?.('content-type') || '';
    if (
      contentType &&
      !contentType.toLowerCase().includes('application/json')
    ) {
      const error = new Error(
        `Expected JSON response but received ${contentType}`
      );
      error.response = response;
      error.status = response.status;
      error.code = 'NON_JSON_RESPONSE';
      throw error;
    }

    return await response.json();
  }

  function isExpectedServiceAuthError(error) {
    return error?.data?.code === 'NOT_AUTHENTICATED' && !!error.data.service;
  }

  // A 409 that asks the caller to confirm an action (e.g. deleting a collection
  // that still contains lists) is expected control flow, not a failure: the
  // caller handles it by prompting the user, so it must not be logged as an error.
  function isExpectedConfirmationError(error) {
    return error?.requiresConfirmation === true;
  }

  async function request(url, options = {}, csrfRetried = false) {
    try {
      const socketId = getRealtimeSyncModuleInstance()?.getSocket?.()?.id;

      const isFormData =
        FormDataCtor !== null && options.body instanceof FormDataCtor;
      const headers = {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        ...options.headers,
      };

      if (socketId) {
        headers['X-Socket-ID'] = socketId;
      }

      const method = options.method || 'GET';
      const listMatch =
        /^\/api\/lists\/([^/?]+)(?:\/(items|reorder))?(?:\/|\?|$)/.exec(url);
      const trackMatch = /^\/api\/track-picks\/([^/?]+)/.exec(url);
      const listId = listMatch
        ? decodeURIComponent(listMatch[1])
        : trackMatch
          ? getItemListId(decodeURIComponent(trackMatch[1]))
          : null;
      const conditionalWrite =
        listId &&
        (method === 'PUT' ||
          (method === 'PATCH' && listMatch?.[2] === 'items') ||
          (method === 'POST' && listMatch?.[2] === 'reorder'));
      if (
        conditionalWrite &&
        getListRevision(listId) !== undefined &&
        !headers['If-Match']
      ) {
        headers['If-Match'] = `"${getListRevision(listId)}"`;
      }
      const csrfToken = getCsrfToken();
      if (
        csrfToken &&
        (method === 'POST' ||
          method === 'PUT' ||
          method === 'DELETE' ||
          method === 'PATCH')
      ) {
        headers['X-CSRF-Token'] = csrfToken;
      }

      const { onUploadProgress, ...requestOptions } = options;
      const transport = onUploadProgress ? uploadImpl : fetchImpl;
      const response = await transport(url, {
        ...requestOptions,
        ...(onUploadProgress ? { onUploadProgress } : {}),
        headers,
        credentials: 'same-origin',
      });

      if (!response.ok) {
        let errorData = null;
        try {
          errorData = await readJsonResponse(response);
        } catch (_parseError) {
          /* Use the HTTP status if the error body is unavailable. */
        }
        if (response.status === 401) {
          if (
            errorData &&
            (errorData.code === 'TOKEN_EXPIRED' ||
              errorData.code === 'TOKEN_REFRESH_FAILED' ||
              (errorData.code === 'NOT_AUTHENTICATED' && errorData.service))
          ) {
            const oauthError = new Error(
              errorData.error || `HTTP error! status: ${response.status}`
            );
            oauthError.response = response;
            oauthError.data = errorData;
            throw oauthError;
          }
          redirectToLogin();
          throw sessionExpiredError();
        }

        if (
          response.status === 403 &&
          errorData?.code === 'CSRF_INVALID' &&
          !csrfRetried
        ) {
          try {
            const refreshed = await fetchImpl('/api/auth/csrf', {
              credentials: 'same-origin',
            });
            if (refreshed.ok) {
              const { csrfToken } = await refreshed.json();
              if (typeof csrfToken === 'string' && csrfToken) {
                setCsrfToken(csrfToken);
                return request(url, options, true);
              }
            }
          } catch (_error) {
            /* Keep the original mutation error and its unsaved state. */
          }
        }
        const message =
          typeof errorData?.error === 'string'
            ? errorData.error
            : errorData?.error?.message;
        const error = new Error(
          message || `HTTP error! status: ${response.status}`
        );
        error.response = response;
        error.status = response.status;

        if (errorData) {
          Object.assign(error, errorData);
        }

        throw error;
      }

      const data = await readJsonResponse(response);
      if (data?.listId && data?.revision != null) {
        rememberListRevision(data.listId, data.revision);
      }
      if (listId && method !== 'GET')
        rememberListRevision(
          listId,
          response.headers?.get?.('x-list-revision')
        );
      if (listId && method === 'GET' && Array.isArray(data)) {
        rememberListItems(listId, data);
        Object.defineProperty(data, '_listRevision', {
          value: response.headers?.get?.('x-list-revision'),
        });
      }
      if (Array.isArray(data?.selectedListItems)) {
        Object.defineProperty(data.selectedListItems, '_listRevision', {
          value: data.selectedListRevision,
        });
      }
      return data;
    } catch (error) {
      if (
        error.name !== 'AbortError' &&
        error.code !== 'SESSION_EXPIRED' &&
        !isExpectedServiceAuthError(error) &&
        !isExpectedConfirmationError(error)
      ) {
        logger.error('API call failed:', error);
      }
      throw error;
    }
  }

  function apiCall(url, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const { prepareWrite, transferTarget, ...requestOptions } = options;
    const send = async () => {
      const prepared = prepareWrite ? await prepareWrite() : {};
      return request(url, { ...requestOptions, ...prepared });
    };
    if (method !== 'GET' && /^\/api\/albums\//.test(url))
      return enqueueMetadata('albums', send);
    const match = /^\/api\/lists\/([^/?]+)/.exec(url);
    const track = /^\/api\/track-picks\/([^/?]+)/.exec(url);
    const listId = match
      ? decodeURIComponent(match[1])
      : track
        ? getItemListId(decodeURIComponent(track[1]))
        : null;
    if (listId && transferTarget && listId !== transferTarget) {
      const [first, second] = [listId, transferTarget].sort();
      return enqueueListWrite(first, () => enqueueListWrite(second, send));
    }
    return listId && method !== 'GET' ? enqueueListWrite(listId, send) : send();
  }

  return { apiCall };
}
