/**
 * Single color contract for the mobile album-card rank badge.
 *
 * Initial render and drag reordering must use the same numeral color.
 */
const POSITION_BADGE_COLORS = {
  1: 'var(--medal-gold)',
  2: 'var(--medal-silver)',
  3: 'var(--medal-bronze)',
};

/**
 * @param {number|null} position - 1-based rank
 * @returns {string}
 */
export function getPositionBadgeColor(position) {
  return POSITION_BADGE_COLORS[position] || 'var(--text-ornament)';
}

const positionElements = new WeakMap();

// Preview and drop share the same markup. Keep the model index unchanged
// while dragging so playback and live updates still target the right album.
export function displayPosition(row, position) {
  let badge = positionElements.get(row);
  if (!badge || !row.contains(badge)) {
    badge = row.querySelector(
      '[data-position-element="true"], .position-display'
    );
    if (!badge) return;
    positionElements.set(row, badge);
  }
  const text = badge.querySelector('span') || badge;
  const value = String(position);
  if (text.textContent === value) return;
  // Replacing the text node on every crossing causes frame drops in long lists.
  const numeral = text.firstChild;
  if (
    numeral &&
    numeral.nodeType === numeral.TEXT_NODE &&
    !numeral.nextSibling
  ) {
    numeral.nodeValue = value;
  } else {
    text.textContent = value;
  }
  if (badge.classList.contains('mobile-position-badge')) {
    badge.style.setProperty('--rank-ink', getPositionBadgeColor(position));
  }
}
