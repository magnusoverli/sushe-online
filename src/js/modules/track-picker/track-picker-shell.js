/**
 * Hosts the track picker: an anchored popover on desktop, a bottom sheet on
 * mobile. Both shells expose the same { root, close } so the picker itself
 * never needs to know where it lives.
 */
import { createAnchoredPopover } from '../anchored-popover.js';

/**
 * @param {Object} options
 * @param {Element|DOMRect} options.anchor - What the popover hangs from
 * @param {Function} options.onClose - Called once when the popover closes
 * @param {Document} [options.doc]
 * @returns {{root: HTMLElement, place: Function, close: Function}}
 */
export function createPopoverShell({ anchor, onClose, doc = document }) {
  return createAnchoredPopover({
    anchor,
    onClose,
    doc,
    id: 'trackPicker',
    className: 'track-picker track-picker--popover',
    labelledBy: 'trackPickerTitle',
  });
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
