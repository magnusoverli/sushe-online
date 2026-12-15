/**
 * Which interface the page was rendered with. The server sets
 * <html data-ui="gothic"> for users on Gothic Precision; the classic
 * interface has no attribute.
 *
 * @param {Document} [doc]
 * @returns {boolean}
 */
export function isGothicUi(doc = globalThis.document) {
  return doc?.documentElement?.dataset?.ui === 'gothic';
}
