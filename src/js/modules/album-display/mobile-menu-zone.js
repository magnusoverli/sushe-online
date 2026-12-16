/**
 * The Gothic phone card's title block opens the album menu on a tap, while a
 * touch-and-hold on the same block still starts SortableJS's drag. The zone
 * never stops touch events from bubbling (that would block the drag) and
 * ignores a click that follows a long press or a moved finger.
 */

// Shorter than SortableJS's 300ms touch-and-hold delay (sorting.js), so a
// press long enough to pick the card up is never also a tap.
export const MENU_TAP_MAX_MS = 250;
// Same slack SortableJS allows before cancelling a hold (touchStartThreshold).
export const MENU_TAP_MAX_MOVE_PX = 10;

export function createTapGuard({
  now = () => Date.now(),
  maxMs = MENU_TAP_MAX_MS,
  maxMovePx = MENU_TAP_MAX_MOVE_PX,
} = {}) {
  let touch = null;

  return {
    start(x, y) {
      touch = { x, y, time: now(), moved: false };
    },
    move(x, y) {
      if (!touch) return;
      if (Math.hypot(x - touch.x, y - touch.y) > maxMovePx) touch.moved = true;
    },
    /** True for a click that may open the menu; consumes the touch. */
    isTap() {
      if (!touch) return true; // mouse or keyboard click
      const tap = !touch.moved && now() - touch.time < maxMs;
      touch = null;
      return tap;
    },
  };
}

function firstTouchPoint(event) {
  const point = event.touches?.[0];
  return point ? [point.clientX, point.clientY] : [0, 0];
}

/**
 * @param {HTMLElement|null} zone - The card's [data-album-menu-zone] block
 * @param {Function} onOpen - Opens the album menu
 * @param {Object} [deps] - createTapGuard options (for tests)
 * @returns {boolean} Whether the zone was wired
 */
export function attachMobileMenuZone(zone, onOpen, deps = {}) {
  if (!zone || typeof onOpen !== 'function') return false;
  const guard = createTapGuard(deps);

  zone.addEventListener(
    'touchstart',
    (event) => guard.start(...firstTouchPoint(event)),
    { passive: true }
  );
  zone.addEventListener(
    'touchmove',
    (event) => guard.move(...firstTouchPoint(event)),
    { passive: true }
  );
  zone.addEventListener('click', (event) => {
    if (event.target?.closest?.('a, button')) return;
    if (!guard.isTap()) return;
    event.preventDefault();
    onOpen();
  });
  return true;
}
