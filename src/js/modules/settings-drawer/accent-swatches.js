import { DEFAULT_ACCENT } from '../../utils/color-utils.js';

/**
 * Suggested accent colours in Settings → Visual. Cold tones first; the
 * previous default red last, so going back to it is one click. Any other
 * colour stays available through the colour picker.
 */
export const ACCENT_SWATCHES = [
  { color: DEFAULT_ACCENT, name: 'Glacial silver' },
  { color: '#86b5e9', name: 'Steel blue' },
  { color: '#87d1cb', name: 'Frost' },
  { color: '#a4ce9d', name: 'Lichen' },
  { color: '#e0c782', name: 'Pale gold' },
  { color: '#dc2626', name: 'Classic red' },
];

/**
 * Markup for the swatch row. The swatch matching the current accent is
 * marked pressed.
 * @param {string} current - current accent (#rrggbb)
 * @returns {string}
 */
export function renderAccentSwatches(current) {
  const active = String(current || '').toLowerCase();
  return `<div id="accentSwatches" class="settings-accent-swatches" role="group" aria-label="Suggested accent colors">${ACCENT_SWATCHES.map(
    ({ color, name }) =>
      `<button type="button" class="settings-accent-swatch" data-accent-swatch="${color}" style="--swatch: ${color}" title="${name}" aria-label="${name}" aria-pressed="${color === active}"></button>`
  ).join('')}</div>`;
}

/**
 * Mark the swatch matching an accent as pressed, and the others as not.
 * @param {ParentNode | null} root - the swatch row (absent if not rendered)
 * @param {string} color - #rrggbb
 */
export function syncAccentSwatches(root, color) {
  if (!root) return;
  const active = String(color || '').toLowerCase();
  root.querySelectorAll('[data-accent-swatch]').forEach((swatch) => {
    swatch.setAttribute(
      'aria-pressed',
      String(swatch.getAttribute('data-accent-swatch') === active)
    );
  });
}

export function accentName(color) {
  return (
    ACCENT_SWATCHES.find((s) => s.color.toLowerCase() === color?.toLowerCase())
      ?.name || 'Custom accent'
  );
}
