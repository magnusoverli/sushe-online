/**
 * Keyboard support for the desktop track picker. The focused row is a
 * roving highlight; the keys act on it.
 *   Up/Down move · 1 = I · 2 = II · S = swap · Space = play ·
 *   Backspace/Delete = remove the focused track's pick · Escape = close
 */
const SLOT_KEYS = Object.freeze({ 1: 'primary', 2: 'secondary' });

export function createTrackPickerKeys(actions) {
  const { getRows, getFocused, setFocused, pick, clear, swap, play, close } =
    actions;

  function move(step) {
    const rows = getRows();
    if (!rows.length) return;
    const index = rows.findIndex((row) => row.title === getFocused());
    const next = Math.max(0, Math.min(rows.length - 1, index + step));
    setFocused(rows[index < 0 ? 0 : next].title);
  }

  function handle(event) {
    const { key } = event;
    const inFilter = event.target.matches?.('[data-tp-filter]');
    if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      move(key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (inFilter || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target.matches?.('input, button')) return;
    const focused = getFocused();
    if (SLOT_KEYS[key] && focused) pick(focused, SLOT_KEYS[key]);
    else if (key.toLowerCase() === 's') swap();
    else if (key === ' ' && focused) play(focused);
    else if ((key === 'Backspace' || key === 'Delete') && focused)
      clear(focused);
    else return;
    event.preventDefault();
  }

  return { handle };
}
