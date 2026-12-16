/**
 * The dialog shell every modal shares (the layout the Add Album modal set):
 * a small tracked eyebrow over a display-serif title, a close button, a
 * scrolling body and a footer with a keyboard hint and the actions.
 *
 * Sizes: sm (confirmations), md (forms), lg (tools; fixed height like Add
 * Album). On phones md and lg become full-screen sheets with a back arrow;
 * sm stays a centred card. Styles: src/styles/app/dialog.css, with Gothic
 * Precision refinements in src/styles/gothic/dialog.css.
 *
 * Pure markup builder shared by the server templates and the browser
 * bundle. Every string argument is trusted HTML: callers escape user data.
 */

export const DIALOG_SIZES = Object.freeze(['sm', 'md', 'lg']);

const LAYER_CLASSES = new Map([
  ['base', 'modal-layer'],
  ['elevated', 'modal-layer-elevated'],
  ['top', 'modal-layer-top'],
]);

const CLOSE_ICON = '<i class="fas fa-times" aria-hidden="true"></i>';
const BACK_ICON = '<i class="fas fa-arrow-left" aria-hidden="true"></i>';

function attr(name, value) {
  return value ? ` ${name}="${value}"` : '';
}

function classes(...names) {
  return names.filter(Boolean).join(' ');
}

/**
 * The dialog's eyebrow line: a muted action and an optional bright subject,
 * e.g. "Edit list · Albums of the Year".
 *
 * @param {string} action - Trusted HTML
 * @param {string} [subject] - Trusted HTML
 * @param {string} [subjectId] - id for the subject span, to fill it later
 * @returns {string}
 */
export function dialogEyebrow(action, subject = '', subjectId = '') {
  const subjectHtml =
    subject || subjectId
      ? ` <span class="dialog-eyebrow-sep" aria-hidden="true">·</span> <span class="dialog-eyebrow-subject"${attr('id', subjectId)}>${subject}</span>`
      : '';
  return `${action}${subjectHtml}`;
}

/**
 * @typedef {Object} DialogPanelOptions
 * @property {string} id - Base id; the title gets `${id}Title` unless titleId is given
 * @property {string} title - Trusted HTML
 * @property {string} [eyebrow] - Trusted HTML (see dialogEyebrow)
 * @property {string} [eyebrowId]
 * @property {string} [titleId]
 * @property {string} body - Trusted HTML
 * @property {string} [bodyId]
 * @property {string} [bodyClass]
 * @property {string} [footer] - Action buttons, trusted HTML
 * @property {string} [footerId]
 * @property {string} [footerClass]
 * @property {string|false} [hint] - Footer hint; false hides it
 * @property {'sm'|'md'|'lg'} [size='md']
 * @property {string} [panelClass]
 * @property {string} [panelStyle]
 * @property {string} [closeLabel]
 * @property {string} [role='dialog']
 */

/**
 * @typedef {Object} DialogOverlayOptions
 * @property {'sm'|'md'|'lg'} [size='md']
 * @property {boolean} [hidden=true] - Start hidden (Tailwind .hidden)
 * @property {'base'|'elevated'|'top'} [layer='base']
 * @property {boolean} [sheet] - Full screen on phones; defaults to size !== 'sm'
 * @property {string} [overlayClass]
 */

/**
 * @typedef {DialogPanelOptions & DialogOverlayOptions & { overlayAttrs?: string }} DialogShellOptions
 */

/** @param {DialogPanelOptions} options */
function headerHtml({ id, eyebrow, eyebrowId, title, titleId, closeLabel }) {
  const eyebrowHtml =
    eyebrow || eyebrowId
      ? `<p class="dialog-eyebrow"${attr('id', eyebrowId)}>${eyebrow || ''}</p>`
      : '';
  const label = closeLabel || 'Close';
  return `<header class="dialog-head">
      <button type="button" class="dialog-icon-btn dialog-back" data-dialog-close aria-label="${label}">${BACK_ICON}</button>
      <div class="dialog-heading">
        ${eyebrowHtml}
        <h3 class="display-title dialog-title" id="${titleId || `${id}Title`}">${title}</h3>
      </div>
      <button type="button" class="dialog-icon-btn dialog-close" data-dialog-close aria-label="${label}">${CLOSE_ICON}</button>
    </header>`;
}

/** @param {DialogPanelOptions} options */
function footerHtml({ footer, footerId, footerClass, hint }) {
  if (!footer) return '';
  const hintHtml =
    hint === false
      ? ''
      : `<span class="dialog-hint" aria-hidden="true">${hint || 'Esc to close'}</span>`;
  return `<footer class="${classes('dialog-foot', footerClass)}"${attr('id', footerId)}>
      ${hintHtml}
      <div class="dialog-actions">${footer}</div>
    </footer>`;
}

/**
 * Build a dialog's inner panel (no overlay). For modals whose overlay is
 * built elsewhere, such as createSettingsModal.
 *
 * @param {DialogPanelOptions} options
 * @returns {string}
 */
export function dialogPanel(options) {
  const {
    id,
    title,
    titleId,
    body,
    bodyId,
    bodyClass,
    size = 'md',
    panelClass,
    panelStyle,
    role = 'dialog',
  } = options;
  const resolvedSize = DIALOG_SIZES.includes(size) ? size : 'md';
  const labelId = titleId || `${id}Title`;
  return `<div class="${classes('dialog', `dialog--${resolvedSize}`, panelClass)}" role="${role}" aria-modal="true" aria-labelledby="${labelId}"${attr('style', panelStyle)}>
    ${headerHtml({ ...options, title, titleId: labelId })}
    <div class="${classes('dialog-body', bodyClass)}"${attr('id', bodyId)}>${body}</div>
    ${footerHtml(options)}
  </div>`;
}

/**
 * The overlay's classes: the dimmed full-viewport layer a dialog sits in.
 *
 * @param {DialogOverlayOptions} [options]
 * @returns {string}
 */
export function dialogOverlayClasses({
  size = 'md',
  hidden = true,
  layer = 'base',
  sheet = size !== 'sm',
  overlayClass,
} = {}) {
  return classes(
    hidden && 'hidden',
    'fixed inset-0 modal-overlay dialog-overlay',
    LAYER_CLASSES.get(layer) || LAYER_CLASSES.get('base'),
    sheet && 'dialog-overlay--sheet',
    overlayClass
  );
}

/**
 * Build a whole modal: the dimmed overlay and the dialog panel in it.
 * overlayAttrs adds raw attributes to the overlay, e.g. data markers.
 *
 * @param {DialogShellOptions} options
 * @returns {string}
 */
export function dialogShell(options) {
  const { id, overlayAttrs = '' } = options;
  return `<div${attr('id', id)} class="${dialogOverlayClasses(options)}"${overlayAttrs ? ` ${overlayAttrs}` : ''}>
  ${dialogPanel(options)}
</div>`;
}

/**
 * One option in a dialog's stacked choices: a framed button with a title
 * and an optional description.
 *
 * @param {string} id
 * @param {string} title - Trusted HTML
 * @param {string} [description] - Trusted HTML
 * @param {string} [icon] - Font Awesome classes, e.g. 'fab fa-spotify'
 * @returns {string}
 */
export function dialogChoice(id, title, description = '', icon = '') {
  const iconHtml = icon ? `<i class="${icon}" aria-hidden="true"></i>` : '';
  const descriptionHtml = description
    ? `<span class="dialog-choice-desc">${description}</span>`
    : '';
  return `<button type="button"${attr('id', id)} class="dialog-choice">${iconHtml}<span class="dialog-choice-text"><span class="dialog-choice-title">${title}</span>${descriptionHtml}</span></button>`;
}

/**
 * The album a dialog acts on: cover, title and artist, each with an id
 * (`${prefix}AlbumCover`, `${prefix}AlbumTitle`, `${prefix}ArtistName`) for
 * the opener to fill.
 *
 * @param {string} prefix
 * @returns {string}
 */
export function dialogSubject(prefix) {
  return `<div class="dialog-subject">
      <div id="${prefix}AlbumCover" class="dialog-subject-cover"><i class="fas fa-compact-disc text-ornament" aria-hidden="true"></i></div>
      <div class="dialog-subject-text">
        <p id="${prefix}AlbumTitle" class="dialog-subject-title"></p>
        <p id="${prefix}ArtistName" class="dialog-subject-sub"></p>
      </div>
    </div>`;
}
