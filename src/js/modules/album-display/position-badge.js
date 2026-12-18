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
