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

// Default accent color used across all templates (glacial silver)
const DEFAULT_ACCENT = '#c0d0e0';

// Text colours for content on an accent fill: obsidian and porcelain from
// the design palette (src/styles/shared/tokens.css), with pure black and
// white as the fallback for mid-tone accents (one of them always reaches
// 4.5:1).
const ACCENT_TEXT_PALETTE = ['#0c0d0f', '#e9e8e5'];
const ACCENT_TEXT_FALLBACK = ['#000000', '#ffffff'];
const MIN_TEXT_CONTRAST = 4.5;

/**
 * WCAG relative luminance of a #rrggbb colour.
 * @param {string} hex
 * @returns {number} 0 (black) to 1 (white)
 */
function relativeLuminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const [r, g, b] = [rgb.r, rgb.g, rgb.b].map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * WCAG contrast ratio between two #rrggbb colours.
 * @param {string} a
 * @param {string} b
 * @returns {number} 1 to 21
 */
function contrastRatio(a, b) {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort(
    (x, y) => y - x
  );
  return (light + 0.05) / (dark + 0.05);
}

/**
 * The candidate that contrasts most with a background.
 * @param {string[]} candidates - #rrggbb colours
 * @param {string} background - #rrggbb
 * @returns {string}
 */
function bestContrast(candidates, background) {
  return candidates.reduce((best, candidate) =>
    contrastRatio(candidate, background) > contrastRatio(best, background)
      ? candidate
      : best
  );
}

/**
 * Text colour for content on an accent fill: the palette's dark or light
 * text colour, whichever contrasts more; pure black or white when neither
 * reaches 4.5:1.
 * @param {string} color - #rrggbb accent
 * @returns {string}
 */
function accentTextColor(color) {
  const text = bestContrast(ACCENT_TEXT_PALETTE, color);
  return contrastRatio(text, color) >= MIN_TEXT_CONTRAST
    ? text
    : bestContrast(ACCENT_TEXT_FALLBACK, color);
}

/**
 * The --accent-* CSS variables derived from one accent colour. Shared by the
 * server (generateAccentCssVars) and the browser (live accent changes), so
 * both always derive the same set.
 *
 * @param {string} color - #rrggbb accent
 * @param {object} [options]
 * @param {boolean} [options.includeSubtle=true] - Include --accent-subtle vars
 * @returns {Record<string, string>} variable name to value
 */
function accentCssVarMap(color, options = {}) {
  const { includeSubtle = true } = options;
  /** @type {Record<string, string>} */
  const vars = {
    '--accent-color': color,
    '--accent-hover': adjustColor(color, -30),
    '--accent-light': adjustColor(color, 40),
    '--accent-dark': adjustColor(color, -50),
    '--accent-text': accentTextColor(color),
    '--accent-shadow': colorWithOpacity(color, 0.4),
  };
  if (includeSubtle) {
    vars['--accent-subtle'] = colorWithOpacity(color, 0.2);
    vars['--accent-subtle-strong'] = colorWithOpacity(color, 0.3);
  }
  return vars;
}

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
  const color = user?.accentColor || DEFAULT_ACCENT;
  return Object.entries(accentCssVarMap(color, options))
    .map(([name, value]) => `${name}: ${value};`)
    .join('\n      ');
}

module.exports = {
  accentCssVarMap,
  accentTextColor,
  adjustColor,
  colorWithOpacity,
  contrastRatio,
  DEFAULT_ACCENT,
  generateAccentCssVars,
};
