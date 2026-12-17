/**
 * Gothic Precision desktop header: the album search starts as a spyglass
 * beside About and Settings and opens into the search field.
 *
 * Opens on a spyglass click (focusing the field). Closes again when the
 * field is empty and focus leaves the search, or on Escape in an empty
 * field. A click outside the search, its results and its options, or on
 * another header action, collapses even a populated field, keeping the
 * query available when the user returns.
 * The search itself (results, options, clear) is album-search.js; this only
 * owns the open/closed state. Does nothing on pages without the spyglass.
 *
 * @module header-search-toggle
 */

const OPEN_CLASS = 'is-open';

/**
 * @param {Object} [deps]
 * @param {Document} [deps.doc]
 * @param {(fn: Function) => void} [deps.defer] - run after focus settles
 */
export function createHeaderSearchToggle(deps = {}) {
  const doc = deps.doc || globalThis.document;
  const defer = deps.defer || ((fn) => setTimeout(fn, 0));

  const container = () => doc.getElementById('albumSearchContainer');
  const toggle = () => doc.getElementById('albumSearchToggle');
  const input = () => doc.getElementById('albumSearchInput');

  const isOpen = () => Boolean(container()?.classList.contains(OPEN_CLASS));
  const isEmpty = () => !(input()?.value || '').trim();

  function setOpen(open) {
    const box = container();
    if (!box || !toggle()) return;
    box.classList.toggle(OPEN_CLASS, open);
    toggle().setAttribute('aria-expanded', String(open));
  }

  function open() {
    setOpen(true);
    input()?.focus();
  }

  function close({ refocus = false } = {}) {
    setOpen(false);
    if (refocus) toggle()?.focus();
  }

  // The results panel and the options popover are mounted on <body>.
  function isSearchSurface(target) {
    return ['albumSearchResults', 'albumSearchOptions'].some((id) =>
      doc.getElementById(id)?.contains(target)
    );
  }

  function handleClick(event) {
    const target = event.target;
    if (
      isOpen() &&
      !target?.closest?.('#albumSearchContainer') &&
      !isSearchSurface(target)
    ) {
      close();
      return;
    }
    if (!event.target?.closest?.('#albumSearchToggle')) return;
    event.preventDefault();
    if (!isOpen()) open();
    else if (isEmpty()) close();
    else input()?.focus();
  }

  function handleFocusOut(event) {
    const options = doc.getElementById('albumSearchOptions');
    if (
      !event.target?.closest?.('#albumSearchContainer') &&
      !options?.contains(event.target)
    )
      return;
    defer(() => {
      const box = container();
      if (
        !box ||
        box.contains(doc.activeElement) ||
        options?.contains(doc.activeElement)
      )
        return;
      if (isOpen() && isEmpty()) close();
    });
  }

  function handleKeydown(event) {
    if (event.key !== 'Escape' || event.target?.id !== 'albumSearchInput') {
      return;
    }
    // album-search.js closes an open results panel first; only an empty,
    // settled field closes the search itself.
    if (isOpen() && isEmpty() && event.defaultPrevented !== true) {
      close({ refocus: true });
    }
  }

  function initialize() {
    if (!toggle()) return;
    doc.addEventListener('click', handleClick, true);
    doc.addEventListener('focusout', handleFocusOut);
    doc.addEventListener('keydown', handleKeydown);
  }

  return { initialize, open, close, isOpen };
}
