const GAP = 4;
const MARGIN = 10;
let dismissCurrent;

export function popoverBounds(rect, size, viewport) {
  const below = viewport.height - MARGIN - rect.bottom - GAP;
  const above = rect.top - MARGIN - GAP;
  const flip = below < size.height && above > below;
  const height = Math.min(size.height, Math.max(0, flip ? above : below));
  const rightLimit = viewport.width - MARGIN - size.width;
  return {
    left: Math.max(MARGIN, Math.min(rect.left, rightLimit)),
    top: flip ? rect.top - GAP - height : rect.bottom + GAP,
    height,
  };
}

function placePopover(popover, rect, win) {
  popover.style.removeProperty('--popover-space');
  const bounds = popoverBounds(rect, popover.getBoundingClientRect(), {
    width: win.innerWidth,
    height: win.innerHeight,
  });
  popover.style.setProperty('--popover-space', `${bounds.height}px`);
  popover.style.left = `${bounds.left}px`;
  popover.style.top = `${bounds.top}px`;
}

// Ignore scrolling inside the editor itself. An anchor can disappear when
// the list is rebuilt, a column is hidden, or the viewport changes layout.
function watchAnchor(anchor, root, owns, close, signal) {
  const win = root.ownerDocument.defaultView;
  const observer = new win.ResizeObserver(place);
  const container = anchor.closest?.('#albumContainer');
  const lock = new win.MutationObserver(place);
  if (container)
    lock.observe(container, {
      attributes: true,
      attributeFilter: ['data-list-locked'],
    });
  if (anchor.getBoundingClientRect) observer.observe(anchor);
  observer.observe(root);
  signal.addEventListener('abort', () => {
    observer.disconnect();
    lock.disconnect();
  });
  function place() {
    if (signal.aborted) return;
    const rect = anchor.getBoundingClientRect?.() ?? anchor;
    const bounds = container?.getBoundingClientRect();
    if (
      anchor.isConnected === false ||
      rect.width === 0 ||
      container?.hasAttribute('data-list-locked') ||
      rect.bottom <= (bounds?.top ?? 0) ||
      rect.top >= (bounds?.bottom ?? win.innerHeight)
    ) {
      close();
      return;
    }
    placePopover(root, rect, win);
  }
  win.addEventListener('resize', place, { signal });
  win.addEventListener(
    'scroll',
    (event) => {
      if (!root.contains(event.target) && !owns(event.target)) place();
    },
    { capture: true, signal }
  );
  return place;
}

// Desktop album editors share one non-modal surface. A comment can save
// asynchronously on dismissal, while Escape and explicit Cancel discard it.
export function createAnchoredPopover({
  anchor,
  id,
  className,
  labelledBy,
  onClose,
  onCancel = () => {},
  onOutside = () => {},
  owns = () => false,
  doc = document,
}) {
  dismissCurrent?.();
  const root = doc.createElement('div');
  root.id = id;
  root.className = className;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-labelledby', labelledBy);
  doc.body.appendChild(root);
  const anchorElement = anchor?.contains ? anchor : null;
  const listeners = new AbortController();
  const { signal } = listeners;
  const place = watchAnchor(anchor, root, owns, close, signal);

  function close(restoreFocus = false) {
    if (signal.aborted) return;
    listeners.abort();
    dismissCurrent = null;
    root.remove();
    onClose();
    if (restoreFocus) anchorElement?.focus({ preventScroll: true });
  }

  function dismiss() {
    onOutside();
    close();
  }

  function cancel() {
    onCancel();
    close(true);
  }

  function outside(event) {
    if (
      root.contains(event.target) ||
      anchorElement?.contains(event.target) ||
      owns(event.target)
    )
      return;
    dismiss();
  }

  dismissCurrent = dismiss;
  doc.addEventListener('pointerdown', outside, { capture: true, signal });
  doc.addEventListener('focusin', outside, { signal });
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    cancel();
  });
  return { root, place, close, dismiss, cancel, anchorElement };
}
