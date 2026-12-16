/**
 * Mount a modal built in the shared dialog shell (utils/dialog-shell.mjs).
 *
 * @module dialog-mount
 */

import { dialogShell } from '../../../utils/dialog-shell.mjs';

/**
 * Build the modal's overlay element, visible, without attaching it.
 *
 * @param {Object} options - dialogShell options; every string is trusted HTML
 * @param {Document} [doc=document]
 * @returns {HTMLElement} The overlay element
 */
export function buildDialog(options, doc = document) {
  const template = doc.createElement('template');
  template.innerHTML = dialogShell({ hidden: false, ...options }).trim();
  return template.content.firstElementChild;
}

/**
 * Build the modal and append it to the document body. Pair it with
 * createModal for the open/close lifecycle.
 *
 * @param {Object} options - dialogShell options; every string is trusted HTML
 * @param {Document} [doc=document]
 * @returns {HTMLElement} The overlay element
 */
export function mountDialog(options, doc = document) {
  const element = buildDialog(options, doc);
  doc.body.appendChild(element);
  return element;
}
