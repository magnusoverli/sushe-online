export const SUBMENU_GRACE_MS = 100;

// Project the last pointer movement to the near edge of the open panel.
// Straight up/down travel should always switch rows immediately.
export function aimsAtSubmenu(from, to, panel) {
  if (!from || !to || !panel || panel.classList.contains('hidden'))
    return false;
  const dx = to.clientX - from.clientX;
  if (!dx) return false;
  const { left, right, top, bottom } = panel.getBoundingClientRect();
  const edge = dx > 0 ? left : right;
  const remaining = (edge - to.clientX) / dx;
  if (remaining < 0) return false;
  const y = to.clientY + remaining * (to.clientY - from.clientY);
  return y >= top && y <= bottom;
}

export function createSubmenuAim(menu, delay = SUBMENU_GRACE_MS) {
  let previous;
  let pending;
  const remember = (event) => {
    previous = event;
  };
  menu.addEventListener?.('mousemove', remember);

  function cancel() {
    clearTimeout(pending);
    pending = undefined;
  }

  const towards = (event, panel) => aimsAtSubmenu(previous, event, panel);

  function enter(event, openPanel, show) {
    cancel();
    if (event?.type === 'mouseenter' && towards(event, openPanel)) {
      pending = setTimeout(show, delay);
    } else show();
  }

  function destroy() {
    cancel();
    menu.removeEventListener?.('mousemove', remember);
  }

  return { enter, towards, cancel, destroy };
}
