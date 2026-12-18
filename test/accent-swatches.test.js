const { describe, it } = require('node:test');
const assert = require('node:assert');

describe('accent swatches', async () => {
  const { ACCENT_SWATCHES, renderAccentSwatches, syncAccentSwatches } =
    await import('../src/js/modules/settings-drawer/accent-swatches.js');
  const { DEFAULT_ACCENT } = require('../utils/color-utils.js');

  it('starts with the default accent and ends with classic red', () => {
    assert.strictEqual(ACCENT_SWATCHES[0].color, DEFAULT_ACCENT);
    assert.strictEqual(ACCENT_SWATCHES.at(-1).color, '#dc2626');
    for (const { color } of ACCENT_SWATCHES) {
      assert.match(color, /^#[0-9a-f]{6}$/);
    }
  });

  it('marks the current accent as pressed, case-insensitively', () => {
    const html = renderAccentSwatches('#DC2626');
    assert.match(html, /data-accent-swatch="#dc2626"[^>]*aria-pressed="true"/);
    assert.match(
      html,
      new RegExp(
        `data-accent-swatch="${DEFAULT_ACCENT}"[^>]*aria-pressed="false"`
      )
    );
  });

  it('labels every swatch for assistive technology', () => {
    const html = renderAccentSwatches(DEFAULT_ACCENT);
    assert.strictEqual(
      (html.match(/aria-label="/g) || []).length,
      ACCENT_SWATCHES.length + 1
    );
  });

  it('marks only the selected swatch as pressed for every preset', () => {
    const swatches = ACCENT_SWATCHES.map(({ color }) => {
      const attrs = { 'data-accent-swatch': color };
      return {
        getAttribute: (name) => attrs[name],
        setAttribute: (name, value) => {
          attrs[name] = value;
        },
        attrs,
      };
    });
    const root = { querySelectorAll: () => swatches };

    for (const { color } of ACCENT_SWATCHES) {
      syncAccentSwatches(root, color.toUpperCase());
      const pressed = swatches.filter(
        (s) => s.attrs['aria-pressed'] === 'true'
      );
      assert.deepStrictEqual(
        pressed.map((s) => s.attrs['data-accent-swatch']),
        [color]
      );
    }
  });
});
