/**
 * Ornaments of the Gothic Precision interface: the spaced logo with its
 * thorn, and the thorned rule that divides sections. Pure markup builders,
 * shared by the server templates and the browser bundle; colours come from
 * src/styles/gothic/ (strokes use currentColor or classes).
 */

const THORN_PATH = 'M0 5H40M56 5H96M34 5L30 1M38 5L34 9M62 5L66 1M58 5L62 9';
const THORN_GEM_PATH = 'M48 0L51 5L48 10L45 5Z';

const RULE_PATH =
  'M0 10H68M92 10H160M8 10L4 6M20 10L16 14M32 10L28 6M128 10L132 6' +
  'M140 10L144 14M152 10L156 6M58 10L54 6M102 10L106 6';
const RULE_GEM_PATH = 'M80 1L85 10L80 19L75 10Z';

const LOGO_LETTERS = 'S·U·S·H·E';

/** The small thorn drawn under the logo. */
export function gothicThorn(width = 96) {
  return (
    `<svg class="g-thorn" aria-hidden="true" focusable="false" width="${width}" height="10" viewBox="0 0 96 10">` +
    `<path class="g-thorn-line" d="${THORN_PATH}"/>` +
    `<path class="g-thorn-gem" d="${THORN_GEM_PATH}"/></svg>`
  );
}

/**
 * The spaced S·U·S·H·E logo with its thorn.
 *
 * @param {Object} [options]
 * @param {string} [options.tag='div'] - Wrapper element (h1 on auth pages)
 * @param {string} [options.className] - Extra classes for the wrapper
 */
export function gothicLogo({ tag = 'div', className = '' } = {}) {
  const classes = ['g-logo', className].filter(Boolean).join(' ');
  return (
    `<${tag} class="${classes}">` +
    `<span class="g-logo-word" aria-label="SuShe">${LOGO_LETTERS}</span>` +
    `${gothicThorn()}</${tag}>`
  );
}

/** A horizontal hairline with a thorned centrepiece. */
export function gothicRule({ className = '' } = {}) {
  const classes = ['g-rule', className].filter(Boolean).join(' ');
  return (
    `<div class="${classes}" aria-hidden="true">` +
    '<span class="g-rule-line"></span>' +
    '<svg class="g-rule-thorns" focusable="false" width="160" height="20" viewBox="0 0 160 20">' +
    `<path class="g-rule-thorn" d="${RULE_PATH}"/>` +
    `<path class="g-rule-gem" d="${RULE_GEM_PATH}"/></svg>` +
    '<span class="g-rule-line"></span></div>'
  );
}
