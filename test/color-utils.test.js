const test = require('node:test');
const assert = require('node:assert');
const {
  accentCssVarMap,
  accentTextColor,
  adjustColor,
  colorWithOpacity,
  contrastRatio,
  DEFAULT_ACCENT,
  generateAccentCssVars,
} = require('../utils/color-utils.js');

// =============================================================================
// adjustColor tests
// =============================================================================

test('adjustColor should lighten a color with positive amount', () => {
  // Black (#000000) lightened by 50% should be gray
  const result = adjustColor('#000000', 50);
  assert.strictEqual(result, '#7f7f7f');
});

test('adjustColor should darken a color with negative amount', () => {
  // White (#ffffff) darkened by 50% should be gray
  const result = adjustColor('#ffffff', -50);
  assert.strictEqual(result, '#808080');
});

test('adjustColor should handle color without hash prefix', () => {
  const result = adjustColor('000000', 50);
  assert.strictEqual(result, '#7f7f7f');
});

test('adjustColor should clamp values at 255 (white)', () => {
  // Lightening white should still be white
  const result = adjustColor('#ffffff', 50);
  assert.strictEqual(result, '#ffffff');
});

test('adjustColor should clamp values at 0 (black)', () => {
  // Darkening black should still be black
  const result = adjustColor('#000000', -50);
  assert.strictEqual(result, '#000000');
});

test('adjustColor should work with real-world colors', () => {
  // Spotify green (#1DB954)
  const lighter = adjustColor('#1DB954', 20);
  const darker = adjustColor('#1DB954', -20);

  // Should return valid hex colors
  assert.match(lighter, /^#[0-9a-f]{6}$/i);
  assert.match(darker, /^#[0-9a-f]{6}$/i);

  // Lighter should have higher RGB values
  assert.notStrictEqual(lighter, darker);
});

test('adjustColor should handle zero adjustment', () => {
  const result = adjustColor('#1DB954', 0);
  assert.strictEqual(result, '#1db954');
});

test('adjustColor should handle edge case colors', () => {
  // Pure red
  const red = adjustColor('#ff0000', 10);
  assert.match(red, /^#[0-9a-f]{6}$/i);

  // Pure green
  const green = adjustColor('#00ff00', 10);
  assert.match(green, /^#[0-9a-f]{6}$/i);

  // Pure blue
  const blue = adjustColor('#0000ff', 10);
  assert.match(blue, /^#[0-9a-f]{6}$/i);
});

// =============================================================================
// colorWithOpacity tests
// =============================================================================

test('colorWithOpacity should convert hex to rgba', () => {
  const result = colorWithOpacity('#ff0000', 0.5);
  assert.strictEqual(result, 'rgba(255, 0, 0, 0.5)');
});

test('colorWithOpacity should handle full opacity', () => {
  const result = colorWithOpacity('#00ff00', 1);
  assert.strictEqual(result, 'rgba(0, 255, 0, 1)');
});

test('colorWithOpacity should handle zero opacity', () => {
  const result = colorWithOpacity('#0000ff', 0);
  assert.strictEqual(result, 'rgba(0, 0, 255, 0)');
});

test('colorWithOpacity should handle hex without hash', () => {
  const result = colorWithOpacity('ff0000', 0.5);
  assert.strictEqual(result, 'rgba(255, 0, 0, 0.5)');
});

test('colorWithOpacity should handle complex colors', () => {
  // Spotify green
  const result = colorWithOpacity('#1DB954', 0.8);
  assert.strictEqual(result, 'rgba(29, 185, 84, 0.8)');
});

test('colorWithOpacity should return original color for invalid hex', () => {
  // Invalid hex should return the original color
  const result = colorWithOpacity('notacolor', 0.5);
  assert.strictEqual(result, 'notacolor');
});

test('colorWithOpacity should return original color for short hex', () => {
  // Short hex (3 chars) is not supported by hexToRgb
  const result = colorWithOpacity('#fff', 0.5);
  assert.strictEqual(result, '#fff');
});

test('colorWithOpacity should handle decimal opacity values', () => {
  const result = colorWithOpacity('#ffffff', 0.333);
  assert.strictEqual(result, 'rgba(255, 255, 255, 0.333)');
});

// =============================================================================
// DEFAULT_ACCENT tests
// =============================================================================

test('DEFAULT_ACCENT should be glacial silver', () => {
  assert.strictEqual(DEFAULT_ACCENT, '#c0d0e0');
});

// =============================================================================
// contrastRatio / accentTextColor tests
// =============================================================================

test('contrastRatio matches the WCAG extremes and is symmetric', () => {
  assert.strictEqual(contrastRatio('#000000', '#ffffff'), 21);
  assert.strictEqual(contrastRatio('#123456', '#123456'), 1);
  assert.strictEqual(
    contrastRatio('#c0d0e0', '#0c0d0f'),
    contrastRatio('#0c0d0f', '#c0d0e0')
  );
});

test('accentTextColor puts dark text on light accents', () => {
  assert.strictEqual(accentTextColor('#c0d0e0'), '#0c0d0f');
  assert.strictEqual(accentTextColor('#fbbf24'), '#0c0d0f');
});

test('accentTextColor puts light text on dark accents', () => {
  assert.strictEqual(accentTextColor('#1d4ed8'), '#e9e8e5');
  assert.strictEqual(accentTextColor('#7c3aed'), '#e9e8e5');
});

test('accentTextColor always clears 4.5:1 for typical accents', () => {
  for (const accent of ['#c0d0e0', '#dc2626', '#1db954', '#f59e0b']) {
    assert.ok(contrastRatio(accentTextColor(accent), accent) >= 4.5, accent);
  }
});

test('accentCssVarMap derives the full accent set from one colour', () => {
  const vars = accentCssVarMap('#c0d0e0');
  assert.strictEqual(vars['--accent-color'], '#c0d0e0');
  assert.strictEqual(vars['--accent-hover'], adjustColor('#c0d0e0', -30));
  assert.strictEqual(vars['--accent-text'], '#0c0d0f');
  assert.strictEqual(vars['--accent-subtle'], 'rgba(192, 208, 224, 0.2)');
  assert.ok(
    !('--accent-subtle' in accentCssVarMap('#c0d0e0', { includeSubtle: false }))
  );
});

// =============================================================================
// generateAccentCssVars tests
// =============================================================================

test('generateAccentCssVars should include all 8 vars by default', () => {
  const result = generateAccentCssVars();
  assert.ok(result.includes('--accent-color:'));
  assert.ok(result.includes('--accent-hover:'));
  assert.ok(result.includes('--accent-light:'));
  assert.ok(result.includes('--accent-dark:'));
  assert.ok(result.includes('--accent-text:'));
  assert.ok(result.includes('--accent-shadow:'));
  assert.ok(result.includes('--accent-subtle:'));
  assert.ok(result.includes('--accent-subtle-strong:'));
});

test('generateAccentCssVars should use default accent when no user', () => {
  const result = generateAccentCssVars();
  assert.ok(result.includes('#c0d0e0'));
});

test('generateAccentCssVars should use user accent color', () => {
  const result = generateAccentCssVars({ accentColor: '#1DB954' });
  assert.ok(result.includes('#1DB954'));
  assert.ok(!result.includes('#c0d0e0'));
});

test('generateAccentCssVars should omit subtle vars when includeSubtle=false', () => {
  const result = generateAccentCssVars(null, { includeSubtle: false });
  assert.ok(result.includes('--accent-color:'));
  assert.ok(result.includes('--accent-text:'));
  assert.ok(!result.includes('--accent-subtle:'));
  assert.ok(!result.includes('--accent-subtle-strong:'));
});

test('generateAccentCssVars should handle null user gracefully', () => {
  const result = generateAccentCssVars(null);
  assert.ok(result.includes('#c0d0e0'));
});

test('generateAccentCssVars should handle user without accentColor', () => {
  const result = generateAccentCssVars({ name: 'test' });
  assert.ok(result.includes('#c0d0e0'));
});
