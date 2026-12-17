/**
 * Hosts the track picker: an anchored popover on desktop, a bottom sheet on
 * mobile. Both shells expose the same { root, close } so the picker itself
 * never needs to know where it lives.
 */
const POPOVER_GAP_PX = 4;
const VIEWPORT_MARGIN_PX = 10;

function anchorRect(anchor) {
  if (!anchor) return null;
  return typeof anchor.getBoundingClientRect === 'function'
    ? anchor.getBoundingClientRect()
    : anchor;
}

export function placePopover(popover, rect, win = window) {
  const { width, height } = popover.getBoundingClientRect();
  const maxLeft = win.innerWidth - width - VIEWPORT_MARGIN_PX;
  const left = Math.max(VIEWPORT_MARGIN_PX, Math.min(rect.left, maxLeft));
  let top = rect.bottom + POPOVER_GAP_PX;
  if (top + height > win.innerHeight - VIEWPORT_MARGIN_PX) {
    const above = rect.top - height - POPOVER_GAP_PX;
    top =
      above >= VIEWPORT_MARGIN_PX
        ? above
        : Math.max(
            VIEWPORT_MARGIN_PX,
            win.innerHeight - height - VIEWPORT_MARGIN_PX
          );
  }
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
}

/**
 * @param {Object} options
 * @param {Element|DOMRect} options.anchor - What the popover hangs from
 * @param {Function} options.onClose - Called once when the popover closes
 * @param {Document} [options.doc]
 * @returns {{root: HTMLElement, place: Function, close: Function}}
 */
export function createPopoverShell({ anchor, onClose, doc = document }) {
  const root = doc.createElement('div');
  root.id = 'trackPicker';
  root.className = 'track-picker track-picker--popover';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-labelledby', 'trackPickerTitle');
  doc.body.appendChild(root);
  const anchorElement =
    anchor && typeof anchor.contains === 'function' ? anchor : null;

  let closed = false;
  const onPointerDown = (event) => {
    if (root.contains(event.target)) return;
    // A press on the anchor closes through the anchor's own toggle.
    if (anchorElement?.contains(event.target)) return;
    close();
  };
  const onResize = () => close();
  // Escape closes only the popover, not a dialog it may sit on.
  const onKeyDown = (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
    anchorElement?.focus?.();
  };
  doc.addEventListener('keydown', onKeyDown, true);
  const timer = setTimeout(() =>
    doc.addEventListener('pointerdown', onPointerDown, true)
  );
  doc.defaultView?.addEventListener('resize', onResize);

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('keydown', onKeyDown, true);
    doc.defaultView?.removeEventListener('resize', onResize);
    root.remove();
    onClose();
  }

  return {
    root,
    place: () => {
      const rect = anchorRect(anchor);
      if (rect) placePopover(root, rect, doc.defaultView);
    },
    close,
    anchorElement,
  };
}

/**
 * @param {Object} options
 * @param {Function} options.createActionSheet - Shared mobile sheet factory
 * @param {Function} options.onClose
 * @returns {{root: HTMLElement, place: Function, close: Function}}
 */
export function createSheetShell({ createActionSheet, onClose }) {
  const { sheet, close } = createActionSheet({
    contentHtml:
      '<div class="track-picker track-picker--sheet" data-track-picker></div>',
    panelClasses: 'track-picker-sheet-panel',
    labelledBy: 'trackPickerTitle',
    restoreFAB: true,
    onClose,
  });
  sheet.classList.add('track-picker-sheet');
  return {
    root: sheet.querySelector('[data-track-picker]'),
    place: () => {},
    close,
    anchorElement: null,
  };
}
