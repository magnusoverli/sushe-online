/**
 * Album-search execution core (view-agnostic).
 *
 * Owns the debounce, cancellation and request building that
 * the desktop header search and the mobile search overlay share, so the two
 * stay in lockstep. Rendering is delegated entirely to the caller via the
 * onResults / onError / onCleared callbacks — this module touches no DOM.
 */

export const DEBOUNCE_MS = 220;
export const MIN_CHARS = 2;
export const RESULT_LIMIT = 25;

export function shouldSwitchToSearchResultList(result, getCurrentListId) {
  if (!result?.listId || typeof getCurrentListId !== 'function') return true;
  return String(getCurrentListId() || '') !== String(result.listId);
}

/**
 * @param {Object} deps
 * @param {(url: string, options?: Object) => Promise<any>} deps.apiCall
 * @param {() => string[]} [deps.getFields]  Optional field groups to search.
 * @param {(data: any, query: string) => void} [deps.onResults]
 * @param {(error: any, query: string) => void} [deps.onError]
 * @param {() => void} [deps.onCleared]  Query fell below the minimum length.
 * @param {Object} [deps.logger]
 */
export function createSearchRunner(deps = {}) {
  const {
    apiCall,
    getFields = () => [],
    onResults = () => {},
    onError = () => {},
    onCleared = () => {},
    logger = console,
    debounceMs = DEBOUNCE_MS,
    minChars = MIN_CHARS,
    limit = RESULT_LIMIT,
  } = deps;

  let debounceTimer = null;
  let pending = null;
  let lastQuery = '';

  function cancel() {
    clearTimeout(debounceTimer);
    debounceTimer = null;
    pending?.controller.abort();
    pending = null;
  }

  /** Run a search immediately (no debounce). */
  async function run(query) {
    lastQuery = query;
    const params = new URLSearchParams({ q: query, limit: String(limit) });
    const fields = getFields();
    if (fields.length > 0) params.set('fields', fields.join(','));
    const url = `/api/search/albums?${params}`;
    // A single click can trigger focusin and click for the same query.
    if (pending?.url === url) return;
    cancel();
    const controller = new AbortController();
    const { signal } = controller;
    pending = { url, controller };

    try {
      const data = await apiCall(url, { signal });
      // The API cache can still resolve after cancellation.
      if (signal.aborted) return;
      onResults(data, query);
    } catch (error) {
      if (signal.aborted || error?.name === 'AbortError') return;
      logger.warn('Album search failed:', error);
      onError(error, query);
    } finally {
      if (!signal.aborted) pending = null;
    }
  }

  /** Debounced entry point for raw input values. */
  function schedule(value) {
    cancel();
    const query = String(value || '').trim();
    if (query.length < minChars) {
      lastQuery = '';
      onCleared();
      return;
    }
    lastQuery = query;
    debounceTimer = setTimeout(() => run(query), debounceMs);
  }

  /** Re-run the last query (e.g. after the field selection changed). */
  function rerun() {
    if (lastQuery.length >= minChars) run(lastQuery);
  }

  /** Cancel everything and forget the last query. */
  function reset() {
    cancel();
    lastQuery = '';
  }

  return {
    schedule,
    run,
    rerun,
    reset,
    cancel,
    getLastQuery: () => lastQuery,
    minChars,
  };
}
