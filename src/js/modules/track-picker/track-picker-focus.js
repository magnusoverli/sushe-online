/**
 * Focus and scrolling inside the track picker, which re-renders on every
 * change.
 */
// Controls that keep focus across a re-render, found again by attribute.
const FOCUS_KEYS = [
  'data-tp-filter',
  'data-tp-swap',
  'data-tp-clear',
  'data-tp-play',
  'data-tp-close',
  'data-tp-manual',
  'data-tp-retry',
];

export function focusSelector(element) {
  const key = FOCUS_KEYS.find((name) => element.hasAttribute?.(name));
  if (!key) return '.tp-rows';
  const value = element.getAttribute(key);
  return value ? `[${key}="${value.replace(/["\\]/g, '\\$&')}"]` : `[${key}]`;
}

export function restoreFocus(root, selector) {
  const target =
    root.querySelector(selector) ||
    root.querySelector('.tp-rows') ||
    root.querySelector('[data-tp-close]');
  target?.focus({ preventScroll: true });
  if (target?.matches('[data-tp-filter]')) {
    const end = target.value.length;
    target.setSelectionRange?.(end, end);
  }
}

/** Scroll only the list, never the page behind the picker. */
export function revealRow(row) {
  const list = row?.closest('.tp-rows');
  if (!list) return;
  const top = row.offsetTop - list.offsetTop;
  const bottom = top + row.offsetHeight;
  if (top < list.scrollTop) list.scrollTop = top;
  else if (bottom > list.scrollTop + list.clientHeight)
    list.scrollTop = bottom - list.clientHeight;
}
