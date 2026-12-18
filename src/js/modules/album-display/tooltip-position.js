const EDGE = 16;
const GAP = 8;

function horizontalPosition(anchor, width, viewportWidth) {
  const right = anchor.right + GAP;
  if (right + width <= viewportWidth - EDGE) return right;
  const left = anchor.left - width - GAP;
  return left >= EDGE ? left : Math.max(EDGE, (viewportWidth - width) / 2);
}

// Keep the usual side of the badge. Only the vertical limit changes when
// the player appears, including the part of its rail above the footer.
function fitVertically(trigger, tooltip, player, win) {
  let bottom = win.innerHeight - EDGE;
  const footer = player?.getBoundingClientRect();
  if (footer?.height) {
    const rail = player
      .querySelector('.g-player-rail')
      ?.getBoundingClientRect();
    bottom = Math.min(bottom, rail?.height ? rail.top : footer.top);
  }
  tooltip.style.setProperty(
    '--tooltip-space',
    `${Math.max(0, bottom - EDGE)}px`
  );
  const { height } = tooltip.getBoundingClientRect();
  const { top } = trigger.getBoundingClientRect();
  tooltip.style.top = `${Math.max(EDGE, Math.min(top, bottom - height))}px`;
}

export function createTooltipPositioner() {
  let dispose;

  function clear() {
    dispose?.();
    dispose = null;
  }

  function place(trigger, tooltip) {
    clear();
    const doc = tooltip.ownerDocument;
    const win = doc.defaultView;
    const player = doc.querySelector('footer.g-player');
    const left = horizontalPosition(
      trigger.getBoundingClientRect(),
      tooltip.offsetWidth,
      win.innerWidth
    );
    tooltip.style.left = `${left}px`;
    const fit = () => fitVertically(trigger, tooltip, player, win);
    fit();
    const observer = new win.ResizeObserver(fit);
    observer.observe(tooltip);
    if (player) observer.observe(player);
    win.addEventListener('resize', fit);
    dispose = () => {
      observer.disconnect();
      win.removeEventListener('resize', fit);
    };
  }

  return { place, clear };
}
