// color-utils.js
// Utility functions for color manipulation

/**
 * Adjust a hex colour's brightness.
 * @param {string} color - #rrggbb
 * @param {number} amount - percentage points, negative darkens
 * @returns {string}
 */
function adjustColor(color, amount) {
  const num = parseInt(color.replace('#', ''), 16);
  const amt = Math.round(2.55 * amount);
  const R = (num >> 16) + amt;
  const G = ((num >> 8) & 0x00ff) + amt;
  const B = (num & 0x0000ff) + amt;
  return (
    '#' +
    (
      0x1000000 +
      (R < 255 ? (R < 1 ? 0 : R) : 255) * 0x10000 +
      (G < 255 ? (G < 1 ? 0 : G) : 255) * 0x100 +
      (B < 255 ? (B < 1 ? 0 : B) : 255)
    )
      .toString(16)
      .slice(1)
  );
}

/**
 * Convert #rrggbb to RGB channels.
 * @param {string} hex
 * @returns {{ r: number, g: number, b: number } | null}
 */
function hexToRgb(hex) {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result
    ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16),
      }
    : null;
}

/**
 * Express a hex colour as rgba() with the given opacity.
 * @param {string} color - #rrggbb
 * @param {number} opacity - 0 to 1
 * @returns {string}
 */
function colorWithOpacity(color, opacity) {
  const rgb = hexToRgb(color);
  return rgb ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${opacity})` : color;
}

// Default accent color used across all templates
const DEFAULT_ACCENT = '#dc2626';

/**
 * Generate CSS custom property declarations for accent theming.
 * Returns a string of CSS variable declarations (without :root wrapper).
 *
 * @param {Partial<import('../db/types').User>} [user] - User object with optional accentColor
 * @param {object} [options]
 * @param {boolean} [options.includeSubtle=true] - Include --accent-subtle vars
 * @returns {string} CSS variable declarations
 */
function generateAccentCssVars(user, options = {}) {
  const { includeSubtle = true } = options;
  const color = user?.accentColor || DEFAULT_ACCENT;
  let vars = `--accent-color: ${color};
      --accent-hover: ${adjustColor(color, -30)};
      --accent-light: ${adjustColor(color, 40)};
      --accent-dark: ${adjustColor(color, -50)};
      --accent-shadow: ${colorWithOpacity(color, 0.4)};
      --accent-glow: ${colorWithOpacity(color, 0.5)};`;
  if (includeSubtle) {
    vars += `
      --accent-subtle: ${colorWithOpacity(color, 0.2)};
      --accent-subtle-strong: ${colorWithOpacity(color, 0.3)};`;
  }
  return vars;
}

module.exports = {
  adjustColor,
  colorWithOpacity,
  DEFAULT_ACCENT,
  generateAccentCssVars,
};
