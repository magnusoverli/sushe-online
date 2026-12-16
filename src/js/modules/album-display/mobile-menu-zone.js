/**
 * The Gothic phone card's title block opens the album menu on a tap, while a
 * touch-and-hold on the same block still starts SortableJS's drag. The zone
 * never stops touch events from bubbling (that would block the drag) and
 * ignores a click that follows a long press or a moved finger.
 */

import { MENU_TAP_MAX_MS, MOBILE_DRAG_OPTIONS } from '../mobile-gestures.js';

export function createTapGuard({
  now = () => globalThis.performance.now(),
  maxMs = MENU_TAP_MAX_MS,
  maxMovePx = MOBILE_DRAG_OPTIONS.touchStartThreshold,
} = {}) {
  let touch = null;
  let pendingTap = null;

  function move(x, y) {
    if (!touch) return;
    if (Math.hypot(x - touch.x, y - touch.y) > maxMovePx) touch.moved = true;
  }

  function reset() {
    touch = null;
    pendingTap = null;
  }

  return {
    start(x, y) {
      reset();
      touch = { x, y, time: now(), moved: false };
    },
    move,
    end(point) {
      if (!touch) return;
      if (point) move(point.clientX, point.clientY);
      // Measure the press itself, not the delay until the browser emits click.
      pendingTap = !touch.moved && now() - touch.time < maxMs;
      touch = null;
    },
    cancel: reset,
    isTap(event = {}) {
      // A scroll can end without a click. Don't apply it to a later mouse click.
      const independent = event.pointerType
        ? event.pointerType !== 'touch'
        : event.detail === 0 ||
          event.sourceCapabilities?.firesTouchEvents === false;
      const tap = independent || (!touch && pendingTap !== false);
      reset();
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
  zone.addEventListener(
    'touchend',
    (event) => guard.end(event.changedTouches?.[0]),
    { passive: true }
  );
  zone.addEventListener('touchcancel', guard.cancel, { passive: true });
  zone.addEventListener('click', (event) => {
    if (event.target?.closest?.('a, button')) return;
    if (!guard.isTap(event)) return;
    // The document click handler would otherwise restore the FAB over the sheet.
    event.stopPropagation();
    event.preventDefault();
    onOpen();
  });
  return true;
}
