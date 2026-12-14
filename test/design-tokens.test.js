/**
 * Guards for the design-token layer (src/styles/shared/tokens.css and
 * src/styles/global/tokens.css). Colours, radii and shadows live in the
 * token files so the UI can be restyled from one place; these tests keep
 * raw values from creeping back into component CSS.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_ACCENT } = require('../utils/color-utils.js');
const {
  rewriteFontCss,
  FONT_SOURCES,
} = require('../scripts/build-vendor-assets.js');

const ROOT = path.join(__dirname, '..');
const STYLES = path.join(ROOT, 'src', 'styles');
const SHARED_TOKENS = path.join(STYLES, 'shared', 'tokens.css');
const THEME_TOKENS = path.join(STYLES, 'global', 'tokens.css');
const TOKEN_FILES = new Set([SHARED_TOKENS, THEME_TOKENS]);

// Token families that must be defined in a token file when referenced.
// Runtime-injected variables (--accent-color, --progress, ...) are not here.
const TOKEN_FAMILIES = [
  'palette',
  'surface',
  'text',
  'border',
  'hairline',
  'tint',
  'scrim',
  'control',
  'scrollbar',
  'shadow',
  'radius',
  'medal',
  'z',
  'danger',
  'success',
  'warning',
  'info',
  'accent-default',
  'font-display',
];

function isDesignToken(name) {
  return TOKEN_FAMILIES.some(
    (family) => name === `--${family}` || name.startsWith(`--${family}-`)
  );
}

function cssFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return cssFiles(full);
    return entry.name.endsWith('.css') ? [full] : [];
  });
}

function withoutComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function componentStyles() {
  return cssFiles(STYLES)
    .filter((file) => !TOKEN_FILES.has(file))
    .map((file) => ({
      rel: path.relative(STYLES, file),
      css: withoutComments(fs.readFileSync(file, 'utf8')),
    }));
}

function definedTokens() {
  const names = new Set();
  for (const file of TOKEN_FILES) {
    const css = withoutComments(fs.readFileSync(file, 'utf8'));
    for (const match of css.matchAll(/(--[a-z0-9-]+)\s*:/g)) {
      names.add(match[1]);
    }
  }
  return names;
}

describe('design tokens', () => {
  it('keeps the CSS accent default in step with DEFAULT_ACCENT', () => {
    const css = fs.readFileSync(SHARED_TOKENS, 'utf8');
    const match = css.match(/--accent-default:\s*([^;]+);/);
    assert.ok(match, 'expected --accent-default in shared/tokens.css');
    assert.strictEqual(match[1].trim().toLowerCase(), DEFAULT_ACCENT);
  });

  it('keeps hex colours out of component CSS', () => {
    const offenders = componentStyles().flatMap(({ rel, css }) =>
      [...css.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => `${rel}: ${m[0]}`)
    );
    assert.deepStrictEqual(offenders, [], 'use a token from shared/tokens.css');
  });

  it('keeps coloured rgba() out of component CSS', () => {
    const neutral = /^rgba\(\s*(0\s*,\s*0\s*,\s*0|255\s*,\s*255\s*,\s*255)\s*,/;
    const offenders = componentStyles().flatMap(({ rel, css }) =>
      [...css.matchAll(/rgba\([^)]*\)/g)]
        .filter((m) => !neutral.test(m[0]))
        .map((m) => `${rel}: ${m[0]}`)
    );
    assert.deepStrictEqual(
      offenders,
      [],
      'use color-mix(in srgb, var(--token) N%, transparent)'
    );
  });

  it('routes white overlays through the hairline and tint tokens', () => {
    const offenders = componentStyles().flatMap(({ rel, css }) =>
      [...css.matchAll(/rgba\(\s*255\s*,\s*255\s*,\s*255\s*,[^)]*\)/g)].map(
        (m) => `${rel}: ${m[0]}`
      )
    );
    assert.deepStrictEqual(
      offenders,
      [],
      'use --hairline, --hairline-strong, --tint or --tint-active'
    );
  });

  it('uses no backdrop blur (flat, opaque layers)', () => {
    const css = componentStyles()
      .filter(({ css: text }) => /backdrop-filter/.test(text))
      .map(({ rel }) => rel);
    assert.deepStrictEqual(css, [], 'backdrop-filter in component CSS');

    const markup = [
      ...fs
        .readdirSync(path.join(ROOT, 'views'))
        .filter((file) => file.endsWith('.ejs'))
        .map((file) => path.join('views', file)),
      ...fs
        .readdirSync(path.join(ROOT, 'templates'))
        .filter((file) => file.endsWith('.js'))
        .map((file) => path.join('templates', file)),
    ].filter((rel) =>
      /backdrop-blur/.test(fs.readFileSync(path.join(ROOT, rel), 'utf8'))
    );
    assert.deepStrictEqual(markup, [], 'backdrop-blur-* utility in markup');
  });

  it('defines every design token that component CSS references', () => {
    const defined = definedTokens();
    const missing = componentStyles().flatMap(({ rel, css }) =>
      [...css.matchAll(/var\(\s*(--[a-z0-9-]+)/g)]
        .map((m) => m[1])
        .filter((name) => isDesignToken(name) && !defined.has(name))
        .map((name) => `${rel}: ${name}`)
    );
    assert.deepStrictEqual(missing, []);
  });
});

describe('self-hosted fonts', () => {
  it('points font URLs at the shared files folder and lists the files', () => {
    const css = `@font-face {
  font-family: 'Inter Variable';
  src: url(./files/inter-latin-wght-normal.woff2) format('woff2-variations');
}
@font-face {
  src: url(./files/a.woff2) format('woff2'), url(./files/a.woff) format('woff');
}`;
    const result = rewriteFontCss(css);

    assert.deepStrictEqual(result.files, [
      'inter-latin-wght-normal.woff2',
      'a.woff2',
      'a.woff',
    ]);
    assert.match(result.css, /url\(files\/inter-latin-wght-normal\.woff2\)/);
    assert.doesNotMatch(result.css, /\.\/files\//);
  });

  it('only lists stylesheets that exist in the installed font packages', () => {
    for (const { pkg, css } of FONT_SOURCES) {
      const root = path.dirname(require.resolve(`${pkg}/package.json`));
      for (const sheet of css) {
        assert.ok(
          fs.existsSync(path.join(root, sheet)),
          `${pkg}/${sheet} not found`
        );
      }
    }
  });

  it('loads no fonts from Google', () => {
    const views = fs
      .readdirSync(path.join(ROOT, 'views'))
      .filter((file) => file.endsWith('.ejs'))
      .map((file) => fs.readFileSync(path.join(ROOT, 'views', file), 'utf8'));
    for (const view of views) {
      assert.doesNotMatch(view, /fonts\.(googleapis|gstatic)\.com/);
    }
  });
});
