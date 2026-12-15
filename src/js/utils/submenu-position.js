/**
 * Placement of context-menu submenus: beside the parent menu on the right,
 * or on the left when the right side lacks room; kept inside the viewport
 * vertically.
 */
const VIEWPORT_MARGIN = 8;

/**
 * @param {{ left: number, right: number }} parentRect - The menu the submenu opens from
 * @param {number} submenuWidth
 * @param {number} viewportWidth
 * @returns {number} The submenu's left edge
 */
export function computeSubmenuLeft(parentRect, submenuWidth, viewportWidth) {
  if (parentRect.right + submenuWidth <= viewportWidth) return parentRect.right;
  const leftSide = parentRect.left - submenuWidth;
  // Neither side fits: use whichever leaves more of the submenu on screen.
  if (
    leftSide >= 0 ||
    -leftSide < parentRect.right + submenuWidth - viewportWidth
  ) {
    return Math.max(0, leftSide);
  }
  return parentRect.right;
}

/**
 * @param {number} anchorTop - Top of the menu item the submenu belongs to
 * @param {number} submenuHeight
 * @param {number} viewportHeight
 * @returns {number} The submenu's top edge
 */
export function computeSubmenuTop(anchorTop, submenuHeight, viewportHeight) {
  const maxTop = viewportHeight - submenuHeight - VIEWPORT_MARGIN;
  return Math.max(VIEWPORT_MARGIN, Math.min(anchorTop, maxTop));
}

/**
 * Position a submenu next to its parent menu. The submenu is measured while
 * invisible; its `hidden` class is left as it was, so callers still decide
 * when it shows.
 *
 * @param {HTMLElement} submenu
 * @param {{ left: number, right: number }} parentRect
 * @param {number} anchorTop
 * @param {{ innerWidth?: number, innerHeight?: number }} [win]
 */
export function placeSubmenu(
  submenu,
  parentRect,
  anchorTop,
  win = globalThis.window
) {
  if (!submenu || !parentRect) return;
  const wasHidden = submenu.classList.contains('hidden');
  const { visibility } = submenu.style;
  submenu.style.visibility = 'hidden';
  submenu.classList.remove('hidden');
  const rect = submenu.getBoundingClientRect();
  const width = rect.width || 0;
  const height = rect.height || 0;
  if (wasHidden) submenu.classList.add('hidden');
  submenu.style.visibility = visibility;

  // Without a known viewport (e.g. no layout), keep the default side.
  const size = (value) => (Number.isFinite(value) ? value : Infinity);
  const left = computeSubmenuLeft(parentRect, width, size(win?.innerWidth));
  const top = computeSubmenuTop(anchorTop, height, size(win?.innerHeight));
  submenu.style.left = `${left}px`;
  submenu.style.top = `${top}px`;
}
