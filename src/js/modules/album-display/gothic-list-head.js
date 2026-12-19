/**
 * Gothic Precision list head (desktop): an eyebrow line, the list name in
 * the display serif, the list actions, and a thorned rule. It sits above the
 * album table in #albumContainer. Actions reuse existing controls:
 * - Columns: the column-visibility toggle button built by album-display.js
 * - ⋮: the sidebar list's own context menu (same items, same handlers)
 * - Add album: the add-album button (#addAlbumFAB), which stays the one
 *   entry point for that flow
 */
import { escapeHtmlAttr as escapeHtml } from '../../utils/html-utils.js';
import { gothicRule } from '../../../../utils/gothic-ornaments.mjs';

const MORE_ICON =
  '<svg class="g-icon" aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M12 3L13.5 5L12 7L10.5 5Z M12 10L13.5 12L12 14L10.5 12Z M12 17L13.5 19L12 21L10.5 19Z"/></svg>';
const COLUMNS_ICON =
  '<svg class="g-icon" aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M3 4H21V20H3Z M9 4V20M15 4V20"/></svg>';
const PLUS_ICON =
  '<svg class="g-icon" aria-hidden="true" focusable="false" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M12 4V20M4 12H20"/></svg>';

/**
 * The eyebrow line: year, main-list marker, any extra details and the
 * album count.
 *
 * @param {{ year?: number|null, isMain?: boolean, details?: string[], count?: number }} meta
 * @returns {string[]} The parts, joined with a middle dot when rendered.
 */
export function gothicListEyebrowParts({
  year = null,
  isMain = false,
  details = [],
  count = 0,
} = {}) {
  const parts = [];
  if (year) parts.push(String(year));
  if (isMain) parts.push('Main list');
  parts.push(...details);
  parts.push(`${count} ${count === 1 ? 'album' : 'albums'}`);
  return parts;
}

function renderEyebrow(meta) {
  return gothicListEyebrowParts(meta)
    .map((part) => `<span>${escapeHtml(part)}</span>`)
    .join('<span class="g-list-head-dot" aria-hidden="true">·</span>');
}

/**
 * Markup of the list head. The Columns button is inserted afterwards
 * (it carries listeners), into [data-g-columns-slot].
 *
 * @param {{ name: string, year?: number|null, isMain?: boolean, count?: number, canAdd?: boolean, canMenu?: boolean }} meta
 */
export function renderGothicListHead(meta) {
  const eyebrow = renderEyebrow(meta);
  return `<div class="g-list-head-row">
      <div class="g-list-head-text">
        <div class="g-eyebrow g-list-head-eyebrow">${eyebrow}</div>
        <div class="g-list-head-title-line">
          <h1 class="g-list-head-title display-title">${escapeHtml(meta.name || '')}</h1>
          <span data-lock-countdown role="timer" hidden></span>
        </div>
      </div>
      <div class="g-list-head-actions">
        <span data-g-columns-slot></span>
        ${meta.canMenu === false ? '' : `<button type="button" class="g-btn g-btn-quiet g-btn-hex g-list-head-more" data-g-list-menu aria-label="List options" title="List options">${MORE_ICON}</button>`}
        ${meta.canAdd === false ? '' : `<button type="button" class="g-btn g-btn-hex-wide g-list-head-add" data-g-add-album>${PLUS_ICON}<span>Add album</span></button>`}
      </div>
    </div>
    ${gothicRule({ className: 'g-list-head-rule' })}`;
}

/**
 * Refresh the eyebrow of a list head already in the page, after an album
 * was added or removed without a full re-render.
 *
 * @param {ParentNode} root - Where to look for the head (e.g. #albumContainer)
 * @param {{ year?: number|null, isMain?: boolean, count?: number }} meta
 * @returns {boolean} Whether a head was found and updated.
 */
export function refreshGothicListEyebrow(root, meta) {
  const eyebrow = root?.querySelector?.('.g-list-head-eyebrow');
  if (!eyebrow) return false;
  eyebrow.innerHTML = renderEyebrow(meta);
  return true;
}

/**
 * Style the column toggle for the list head.
 *
 * @param {HTMLButtonElement} toggleBtn
 */
export function adoptColumnsButton(toggleBtn) {
  toggleBtn.className =
    'column-toggle-btn g-btn g-btn-quiet g-btn-hex g-list-head-columns';
  toggleBtn.innerHTML = COLUMNS_ICON;
  toggleBtn.title = 'Columns';
  toggleBtn.setAttribute('aria-label', 'Columns');
  return toggleBtn;
}

/**
 * Build the list head element and wire its actions.
 *
 * @param {Object} deps
 * @param {Document} deps.doc
 * @param {{ name: string, year?: number|null, isMain?: boolean, count?: number, canAdd?: boolean, canMenu?: boolean }} deps.meta
 * @param {string} [deps.listId] - Needed for the ⋮ list menu
 * @param {Function} [deps.onMenu] - Menu for a view without an owned list ID
 * @param {HTMLButtonElement} [deps.columnsButton]
 * @returns {HTMLElement}
 */
export function createGothicListHead({
  doc,
  meta,
  listId,
  columnsButton,
  onMenu,
}) {
  const head = doc.createElement('header');
  head.className = 'g-list-head';
  head.innerHTML = renderGothicListHead(meta);

  if (columnsButton) {
    head
      .querySelector('[data-g-columns-slot]')
      ?.replaceWith(adoptColumnsButton(columnsButton));
  }

  head.querySelector('[data-g-list-menu]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const win = doc.defaultView;
    const rect = e.currentTarget.getBoundingClientRect();
    const clientX = rect.left;
    const clientY = rect.bottom + 4;
    if (onMenu) return onMenu(clientX, clientY);
    const listButton = doc.querySelector(
      `#listNav .sidebar-list-btn[data-list-id="${win.CSS.escape(listId)}"]`
    );
    if (!listButton) return;
    // The sidebar row owns the list menu; open it under this button.
    listButton.dispatchEvent(
      new win.MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
      })
    );
  });

  head.querySelector('[data-g-add-album]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    doc.getElementById('addAlbumFAB')?.click();
  });

  return head;
}
