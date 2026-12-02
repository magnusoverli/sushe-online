/**
 * Aggregate list (AOTY) API calls for one year.
 */
import { csrfHeaders } from '../modules/csrf-headers.js';

export function createAggregateListApi({
  year,
  csrfToken,
  fetchImpl = globalThis.fetch,
}) {
  async function apiFetch(url, options = {}) {
    const res = await fetchImpl(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...csrfHeaders(csrfToken),
        ...options.headers,
      },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Request failed' }));
      throw new Error(err.error || 'Request failed');
    }
    return res.json();
  }

  const base = `/api/aggregate-list/${year}`;
  return {
    getStatus: () => apiFetch(`${base}/status`),
    getList: () => apiFetch(base),
    hasSeen: () => apiFetch(`${base}/has-seen`),
    markSeen: () => apiFetch(`${base}/mark-seen`, { method: 'POST' }),
  };
}
