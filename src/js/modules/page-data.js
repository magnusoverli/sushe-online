/**
 * Server -> browser page data.
 *
 * Views embed per-request values (CSRF token, current user, year, ...) as
 * <script type="application/json" id="page-data">, written with
 * safeJsonStringify. JSON blocks never execute, so pages need no inline
 * <script> code to hand data to their bundle.
 */

export const PAGE_DATA_ELEMENT_ID = 'page-data';

/**
 * @param {Document} [doc]
 * @returns {Record<string, any>} parsed page data, or {} when absent/invalid
 */
export function readPageData(doc = globalThis.document) {
  const element = doc?.getElementById?.(PAGE_DATA_ELEMENT_ID);
  if (!element) return {};
  try {
    const data = JSON.parse(element.textContent || '{}');
    return data && typeof data === 'object' ? data : {};
  } catch (_error) {
    return {};
  }
}
