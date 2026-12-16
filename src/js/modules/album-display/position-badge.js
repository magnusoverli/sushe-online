/**
 * Single color contract for the mobile album-card rank badge.
 *
 * Both the initial render (getPositionBadgeHtml) and the drag-reorder recolor
 * (updatePositionNumbers) read colors from here, so a reordered badge never
 * keeps a stale rank color. The badge is styled with inline styles, so recolor
 * must set style.borderColor / style.boxShadow (not Tailwind border-* classes).
 *
 * Values are gold (1st), silver (2nd), bronze (3rd), pewter (rest). The rank
 * is told by the medal border alone: no glow (the cold spectrum is matte).
 * Gothic Precision's phone card drops the border and sets the numeral in
 * the medal colour instead (ink, exposed as --rank-ink).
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
