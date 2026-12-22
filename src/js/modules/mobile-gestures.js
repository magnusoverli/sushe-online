// The card and sidebar use the same touch-and-hold gesture for Sortable.
export const MOBILE_DRAG_OPTIONS = Object.freeze({
  delay: 300,
  delayOnTouchOnly: true,
  touchStartThreshold: 10,
  forceFallback: true,
  fallbackTolerance: 5,
});

// Leave a short gap before a hold can start a drag.
const HOLD_MARGIN_MS = 50;
export const MENU_TAP_MAX_MS = MOBILE_DRAG_OPTIONS.delay - HOLD_MARGIN_MS;

function stopTouch(e) {
  e.stopPropagation();
}

// Keep button taps out of the parent row's drag and selection handlers.
export function attachMobileAction(button, action) {
  if (!button) return;
  button.addEventListener('touchstart', stopTouch, { passive: true });
  button.addEventListener('touchend', stopTouch, { passive: true });
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    action();
  });
}
