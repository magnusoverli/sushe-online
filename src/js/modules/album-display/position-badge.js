/**
 * Single color contract for the mobile album-card rank badge.
 *
 * Both renderMobilePositionBadge and updatePositionNumbers set the Classic
 * border color and the Gothic numeral color (--rank-ink) from the same rank.
 */
export const POSITION_BADGE_COLORS = {
  1: { border: 'var(--medal-gold)', ink: 'var(--medal-gold)' },
  2: { border: 'var(--medal-silver)', ink: 'var(--medal-silver)' },
  3: { border: 'var(--medal-bronze)', ink: 'var(--medal-bronze)' },
  default: { border: 'var(--control-edge)', ink: 'var(--text-ornament)' },
};

/**
 * @param {number|null} position - 1-based rank
 * @returns {{ border: string, ink: string }}
 */
export function getPositionBadgeColor(position) {
  return POSITION_BADGE_COLORS[position] || POSITION_BADGE_COLORS.default;
}
