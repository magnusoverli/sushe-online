/**
 * Ornaments of the Gothic Precision interface: the spaced logo with its
 * thorn, and the thorned rule that divides sections. Pure markup builders,
 * shared by the server templates and the browser bundle; colours come from
 * src/styles/gothic/ (strokes use currentColor or classes).
 */

const THORN_PATH = 'M0 5H39M57 5H96M34 5L30 1M38 5L34 9M62 5L66 1M58 5L62 9';

const RULE_PATH =
  'M0 10H69M91 10H160M8 10L4 6M20 10L16 14M32 10L28 6M128 10L132 6' +
  'M140 10L144 14M152 10L156 6M58 10L54 6M102 10L106 6';

/**
 * The Gothic gem, as on the footer player's rail: a long horizontal
 * diamond with a solid body, an outer edge and a faint inner diamond.
 * Proportions follow the rail's 32px gem (half-height 11/64 of the width,
 * inner diamond 18/32 as wide). Colours: .g-gem-* in gothic/ornaments.css.
 *
 * @param {number} cx - Centre x
 * @param {number} cy - Centre y
 * @param {number} width - Tip-to-tip width
 * @returns {string} Three SVG paths
 */
export function gothicGemPaths(cx, cy, width) {
  const round = (n) => Math.round(n * 100) / 100;
  const diamond = (w) => {
    const half = w / 2;
    const rise = round((w * 11) / 64);
    return `M${round(cx - half)} ${cy}l${round(half)} -${rise} ${round(half)} ${rise} -${round(half)} ${rise}z`;
  };
  const outer = diamond(width);
  return (
    `<path class="g-gem-body" d="${outer}"/>` +
    `<path class="g-gem-edge" d="${outer}"/>` +
    `<path class="g-gem-core" d="${diamond((width * 18) / 32)}"/>`
  );
}

const LOGO_LETTERS = 'S·U·S·H·E';

/** The small thorn drawn under the logo. */
export function gothicThorn(width = 96) {
  return (
    `<svg class="g-thorn" aria-hidden="true" focusable="false" width="${width}" height="10" viewBox="0 0 96 10">` +
    `<path class="g-thorn-line" d="${THORN_PATH}"/>` +
    `${gothicGemPaths(48, 5, 18)}</svg>`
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
    `${gothicGemPaths(80, 10, 22)}</svg>` +
    '<span class="g-rule-line"></span></div>'
  );
}

// Two nested hexagons on a 64px grid, pointy-top like the header's
// About / Settings icons, around a thin plus.
const SEAL_OUTER_PATH = 'M32 3L57.1 17.5V46.5L32 61L6.9 46.5V17.5Z';
const SEAL_INNER_PATH = 'M32 8.5L52.3 20.2V43.8L32 55.5L11.7 43.8V20.2Z';
const SEAL_PLUS_PATH = 'M32 22V42M22 32H42';

/** The hexagonal seal drawn inside the phone's floating Add album button. */
export function gothicAddSeal() {
  return (
    '<svg class="g-add-seal" aria-hidden="true" focusable="false" width="64" height="64" viewBox="0 0 64 64">' +
    `<path class="g-add-seal-outer" d="${SEAL_OUTER_PATH}"/>` +
    `<path class="g-add-seal-inner" d="${SEAL_INNER_PATH}"/>` +
    `<path class="g-add-seal-plus" d="${SEAL_PLUS_PATH}"/></svg>`
  );
}
