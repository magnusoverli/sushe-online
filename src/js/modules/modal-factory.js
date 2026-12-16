/**
 * Modal Factory - Lifecycle Management
 *
 * Provides a consistent pattern for creating modals with automatic
 * event listener cleanup, keyboard handling, and backdrop interactions.
 *
 * Replaces duplicated modal boilerplate across:
 * - modals.js (confirmation, reasoning, view reasoning)
 * - duplicate-review-modal.js
 * - manual-album-audit-modal.js
 * - similar-album-modal.js
 *
 * @module modal-factory
 */

import { createFocusManager, applyInert, releaseInert } from './modal-a11y.js';

const modalControllers = new WeakMap();

/**
 * Destroy a managed modal by element, falling back to raw DOM removal for
 * legacy overlays that were not created through createModal.
 *
 * @param {HTMLElement} element - Modal element to destroy
 * @returns {boolean} True when a managed controller handled the destroy
 */
export function destroyModalForElement(element) {
  if (!element) return false;

  const controller = modalControllers.get(element);
  if (!controller) {
    element.remove();
    return false;
  }

  controller.destroy();
  return true;
}

/**
 * @typedef {Object} ModalOptions
 * @property {HTMLElement} element - Modal element
 * @property {HTMLElement} [backdrop] - Backdrop element (for click-to-close). If same as element, clicks on the element itself will close.
 * @property {HTMLElement} [closeButton] - Close button element
 * @property {boolean} [closeOnEscape=true] - Close modal on Escape key
 * @property {boolean} [closeOnBackdrop=true] - Close modal on backdrop click
 * @property {Function} [onOpen] - Callback when modal opens
 * @property {Function} [onClose] - Callback when modal closes
 * @property {Function} [beforeClose] - Callback before close (return false to prevent)
 */

/**
 * Create a managed modal instance with automatic event listener cleanup.
 *
 * @param {ModalOptions} options - Configuration options
 * @returns {Object} Modal controller with open, close, destroy, toggle, isOpen, addListener methods
 */
export function createModal(options) {
  const {
    element,
    backdrop,
    closeButton,
    closeOnEscape = true,
    closeOnBackdrop = true,
    // Lock body scroll while open. Off for bottom sheets that use a
    // replace-at-z-level pattern (their scroll state would otherwise leak).
    lockScroll = true,
    onOpen,
    onClose,
    beforeClose,
    // Accessibility (opt-in): pass `dialog` (the inner panel) to make this an
    // accessible dialog with a focus trap + focus restore. Existing callers
    // that omit these are behaviourally unchanged.
    dialog,
    label,
    labelledBy,
    initialFocus = null,
    inertTargets,
  } = options;

  if (!element) {
    throw new Error('Modal element is required');
  }

  const a11yEnabled = !!(dialog || labelledBy || label || inertTargets);
  // A modal built in the shared dialog shell already marks its inner panel
  // as the dialog; take that rather than nesting a second one on the overlay.
  const dialogEl =
    dialog || element.querySelector?.(':scope > .dialog') || element;
  const focusManager = a11yEnabled
    ? createFocusManager(dialogEl, { initialFocus })
    : null;
  let prevBodyOverflow = '';

  function handleTab(e) {
    if (focusManager) focusManager.handleTab(e);
  }

  // Track all event listeners for cleanup
  const trackedListeners = [];
  let isOpen = false;

  /**
   * Add an event listener and track it for automatic cleanup
   * @param {EventTarget} el - Element to attach listener to
   * @param {string} event - Event name
   * @param {Function} handler - Event handler
   * @param {Object} [opts] - addEventListener options
   */
  function addListener(el, event, handler, opts) {
    if (!el) return;
    el.addEventListener(event, handler, opts);
    trackedListeners.push({ element: el, event, handler, options: opts });
  }

  /**
   * Remove all tracked event listeners
   */
  function removeAllListeners() {
    for (const {
      element: el,
      event,
      handler,
      options: opts,
    } of trackedListeners) {
      el.removeEventListener(event, handler, opts);
    }
    trackedListeners.length = 0;
  }

  /**
   * Handle keyboard events (Escape to close)
   * @param {KeyboardEvent} e
   */
  function handleKeyboard(e) {
    if (e.key === 'Escape' && closeOnEscape) {
      close();
    }
  }

  /**
   * Handle backdrop clicks
   * @param {MouseEvent} e
   */
  function handleBackdropClick(e) {
    if (e.target === backdrop && closeOnBackdrop) {
      close();
    }
  }

  /**
   * Handle close button clicks
   * @param {MouseEvent} e
   */
  function handleCloseButton(e) {
    if (e) e.stopPropagation();
    close();
  }

  /**
   * Open the modal
   */
  function open() {
    if (isOpen) return;

    if (onOpen) {
      onOpen();
    }

    element.classList.remove('hidden');
    isOpen = true;

    // Nesting-safe scroll lock: remember the prior value so closing an inner
    // modal doesn't unlock scroll while an outer modal is still open.
    if (lockScroll) {
      prevBodyOverflow = document.body.style.overflow || '';
      document.body.style.overflow = 'hidden';
    }

    // Accessibility (opt-in)
    if (a11yEnabled) {
      if (!dialogEl.hasAttribute?.('role')) {
        dialogEl.setAttribute('role', 'dialog');
      }
      dialogEl.setAttribute('aria-modal', 'true');
      if (labelledBy) dialogEl.setAttribute('aria-labelledby', labelledBy);
      else if (label && !dialogEl.hasAttribute?.('aria-labelledby')) {
        dialogEl.setAttribute('aria-label', label);
      }
      applyInert(inertTargets);
      focusManager.activate();
      addListener(document, 'keydown', handleTab);
    }

    // Attach event listeners
    if (closeOnEscape) {
      addListener(document, 'keydown', handleKeyboard);
    }

    if (backdrop && closeOnBackdrop) {
      addListener(backdrop, 'click', handleBackdropClick);
    }

    if (closeButton) {
      addListener(closeButton, 'click', handleCloseButton);
    }

    // The shared dialog shell's close and back buttons (utils/dialog-shell.mjs).
    element.querySelectorAll?.('[data-dialog-close]').forEach((button) => {
      if (button !== closeButton) {
        addListener(button, 'click', handleCloseButton);
      }
    });
  }

  /**
   * Close the modal
   * @returns {boolean} True if closed, false if prevented
   */
  function close() {
    if (!isOpen) return true;

    if (beforeClose && beforeClose() === false) {
      return false;
    }

    element.classList.add('hidden');
    isOpen = false;

    if (a11yEnabled) {
      releaseInert(inertTargets);
      focusManager.deactivate();
    }

    if (lockScroll) {
      document.body.style.overflow = prevBodyOverflow;
    }

    removeAllListeners();

    if (onClose) {
      onClose();
    }

    return true;
  }

  /**
   * Destroy the modal and remove from DOM
   */
  function destroy() {
    modalControllers.delete(element);
    close();
    element.remove();
  }

  /**
   * Check if modal is currently open
   * @returns {boolean}
   */
  function getIsOpen() {
    return isOpen;
  }

  /**
   * Toggle modal open/closed
   */
  function toggle() {
    if (isOpen) {
      close();
    } else {
      open();
    }
  }

  const controller = {
    open,
    close,
    destroy,
    toggle,
    isOpen: getIsOpen,
    addListener,
  };

  modalControllers.set(element, controller);
  return controller;
}
