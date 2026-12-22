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
const { DEFAULT_ACCENT, contrastRatio } = require('../utils/color-utils.js');
const {
  fingerprintCssUrls,
  rewriteFontCss,
  rewriteIconFontCss,
  FONT_SOURCES,
  ICON_FONT,
} = require('../scripts/build-vendor-assets.js');

const ROOT = path.join(__dirname, '..');
const STYLES = path.join(ROOT, 'src', 'styles');
const SHARED_TOKENS = path.join(STYLES, 'shared', 'tokens.css');
const THEME_TOKENS = path.join(STYLES, 'global', 'tokens.css');
const TOKEN_FILES = new Set([SHARED_TOKENS, THEME_TOKENS]);
const ICONS = path.join(STYLES, 'global', 'icons.css');
const FILLED_ICONS = path.join(STYLES, 'global', 'icons-filled.css');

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
  'font-body',
  'font-display',
  'font-data',
  'font-icons',
  'icon-scale',
  'texture',
];

// Tailwind's own type scale (--text-sm, --text-sm--line-height, ...) shares
// the --text- prefix with the text colour roles but comes from Tailwind.
const TAILWIND_TYPE_SCALE =
  /^--text-(?:xs|sm|base|lg|[2-9]?xl)(?:--line-height)?$/;

function isDesignToken(name) {
  if (TAILWIND_TYPE_SCALE.test(name)) return false;
  return TOKEN_FAMILIES.some(
    (family) => name === `--${family}` || name.startsWith(`--${family}-`)
  );
}

function filesUnder(dir, extensions) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(full, extensions);
    return extensions.some((ext) => entry.name.endsWith(ext)) ? [full] : [];
  });
}

function cssFiles(dir) {
  return filesUnder(dir, ['.css']);
}

// Markup and scripts that carry Tailwind classes.
function markupSources() {
  return [
    ...filesUnder(path.join(ROOT, 'views'), ['.ejs']),
    ...filesUnder(path.join(ROOT, 'templates'), ['.js']),
    ...filesUnder(path.join(ROOT, 'src', 'js'), ['.js']),
  ];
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

  it('maps every Tailwind colour shade the markup uses onto the palette', () => {
    const theme = fs.readFileSync(THEME_TOKENS, 'utf8');
    const utility =
      /\b(?:bg|text|border|ring|from|via|to|fill|stroke|outline|divide|decoration|shadow)-((?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|zinc|neutral|stone)-\d{2,3})\b/g;
    const unmapped = new Set();
    for (const file of markupSources()) {
      const source = fs.readFileSync(file, 'utf8');
      for (const match of source.matchAll(utility)) {
        if (!theme.includes(`--color-${match[1]}:`)) {
          unmapped.add(`${path.relative(ROOT, file)}: ${match[1]}`);
        }
      }
    }
    assert.deepStrictEqual(
      [...unmapped],
      [],
      'map the shade in global/tokens.css @theme'
    );
  });

  it('keeps text off the low-contrast grays (pewter and darker)', () => {
    // Pewter is 4.1-4.4:1 and gray-600 1.7:1 on the core surfaces. Text
    // uses text-faint instead; decorative icons use text-ornament.
    const lowContrast = /\b(?:text|placeholder)-gray-(?:500|600|700)\b/g;
    const found = markupSources().flatMap((file) =>
      [...fs.readFileSync(file, 'utf8').matchAll(lowContrast)].map(
        (match) => `${path.relative(ROOT, file)}: ${match[0]}`
      )
    );
    assert.deepStrictEqual(
      found,
      [],
      'use text-faint (text) or text-ornament (icons)'
    );
  });

  it('keeps faint text at 4.5:1 on every core surface', () => {
    const tokens = fs.readFileSync(SHARED_TOKENS, 'utf8');
    const value = (name) =>
      tokens.match(new RegExp(`--palette-${name}:\\s*(#[0-9a-f]{6})`, 'i'))[1];
    for (const surface of ['obsidian', 'graphite', 'steel']) {
      const ratio = contrastRatio(value('ash'), value(surface));
      assert.ok(ratio >= 4.5, `ash on ${surface}: ${ratio.toFixed(2)}:1`);
    }
  });

  it('keeps placeholders dimmer than faint text, and empty fields dimmer still', () => {
    const tokens = fs.readFileSync(SHARED_TOKENS, 'utf8');
    const palette = (name) =>
      tokens.match(new RegExp(`--palette-${name}:\\s*(#[0-9a-f]{6})`, 'i'))[1];
    const role = (name) =>
      palette(
        tokens.match(
          new RegExp(`--text-${name}:\\s*var\\(--palette-([a-z]+)\\)`)
        )[1]
      );
    const obsidian = palette('obsidian');
    assert.ok(
      contrastRatio(role('placeholder'), obsidian) <
        contrastRatio(role('faint'), obsidian)
    );
    assert.ok(
      contrastRatio(role('empty-field'), obsidian) <
        contrastRatio(role('placeholder'), obsidian)
    );
  });

  // Placeholders in every column must look the same, so a rule that dims the
  // genre or country columns may only dim values, never the placeholder.
  it('dims genre and country values without dimming their placeholders', () => {
    const css = withoutComments(
      fs.readFileSync(path.join(STYLES, 'app', 'album-grid.css'), 'utf8')
    );
    const dimming = [...css.matchAll(/([^{}]+)\{[^}]*opacity:[^}]*\}/g)]
      .map(([, selector]) => selector.replace(/\s+/g, ' ').trim())
      .filter((selector) => /(?:genre-[12]|country)-cell/.test(selector));
    assert.ok(dimming.length > 0);
    for (const selector of dimming) {
      assert.match(selector, /:not\(\.text-empty-field\)$/);
    }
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

describe('album table text', () => {
  // The first render, the in-place update and the edit-restore paths each
  // write the class of an editable table cell. Without album-cell-text the
  // cell falls back to Tailwind's text-sm and no longer matches the title.
  it('keeps the table text class in every path that rewrites a cell', () => {
    const files = ['album-display.js', 'editable-fields.js'];
    const offenders = files.flatMap((name) =>
      fs
        .readFileSync(path.join(ROOT, 'src', 'js', 'modules', name), 'utf8')
        .split('\n')
        .filter((line) => line.includes('cursor-pointer hover:text-gray-100'))
        .filter((line) => /(?:truncate|line-clamp-2)/.test(line))
        .filter((line) => !line.includes('album-cell-text'))
        .map((line) => `${name}: ${line.trim()}`)
    );
    assert.deepStrictEqual(offenders, []);
  });
});

describe('tailwind classes in templates', () => {
  // Tailwind finds classes by scanning source text. An arbitrary value glued
  // to an interpolation (w-[30px]${...}) is not picked up, so the class is
  // never generated: leave a space before the ${.
  it('never glues an arbitrary-value class to an interpolation', () => {
    const glued = markupSources().flatMap((file) =>
      [
        ...fs.readFileSync(file, 'utf8').matchAll(/[\w:-]+-\[[^\]\s]+\]\$\{/g),
      ].map(([match]) => `${path.relative(ROOT, file)}: ${match}`)
    );
    assert.deepStrictEqual(glued, []);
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

  it('adds a content hash to relative font URLs only', () => {
    const css = `src: url(files/a.woff2) format('woff2');
src: url(../webfonts/b.woff2);
src: url(data:font/woff2;base64,AAAA);
src: url(https://example.com/c.woff2);`;
    const contents = { 'files/a.woff2': 'a', '../webfonts/b.woff2': 'b' };

    const result = fingerprintCssUrls(css, (ref) => contents[ref]);

    assert.match(result, /url\(files\/a\.woff2\?v=[a-f0-9]{12}\)/);
    assert.match(result, /url\(\.\.\/webfonts\/b\.woff2\?v=[a-f0-9]{12}\)/);
    assert.match(result, /url\(data:font\/woff2;base64,AAAA\)/);
    assert.match(result, /url\(https:\/\/example\.com\/c\.woff2\)/);
  });

  it('links the vendor stylesheets through the asset helper', () => {
    for (const view of ['spotify-page.ejs', 'aggregate-list-page.ejs']) {
      const source = fs.readFileSync(path.join(ROOT, 'views', view), 'utf8');
      assert.doesNotMatch(source, /href="\/vendor\//, `${view}: use asset()`);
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

describe('icons', () => {
  // Brand marks stay on Font Awesome's brand font.
  const BRAND_ICONS = new Set([
    'apple',
    'bandcamp',
    'soundcloud',
    'spotify',
    'telegram',
    'youtube',
  ]);
  // Built from a template literal (fa-${locked ? 'unlock' : 'lock'}).
  const DYNAMIC_ICONS = ['lock', 'unlock'];
  const MODIFIER =
    /^(?:solid|regular|brands|classic|fw|xs|sm|lg|xl|\dx|spin|pulse|beat|bounce|fade|flip|shake|border|inverse)$/;

  function usedIcons() {
    const names = new Set(DYNAMIC_ICONS);
    for (const file of markupSources()) {
      const source = fs.readFileSync(file, 'utf8');
      for (const match of source.matchAll(/\bfa-([a-z0-9-]+)\b/g)) {
        if (!MODIFIER.test(match[1]) && !BRAND_ICONS.has(match[1])) {
          names.add(match[1]);
        }
      }
    }
    return names;
  }

  function mappedIcons(file = ICONS) {
    const css = fs.readFileSync(file, 'utf8');
    return new Map(
      [
        ...css.matchAll(
          /&\.fa-([a-z0-9-]+)\s*{\s*--fa:\s*'\\([0-9a-f]+)';\s*\/\*\s*([a-z0-9-]+)\s*\*\//g
        ),
      ].map(([, name, codepoint, tabler]) => [name, { codepoint, tabler }])
    );
  }

  it('maps every icon the markup uses onto a Tabler glyph', () => {
    const mapped = mappedIcons();
    const missing = [...usedIcons()].filter((name) => !mapped.has(name));
    assert.deepStrictEqual(missing, [], 'add the icon to global/icons.css');
  });

  it('leaves brand icons on Font Awesome', () => {
    const mapped = mappedIcons();
    const remapped = [...BRAND_ICONS].filter((name) => mapped.has(name));
    assert.deepStrictEqual(remapped, []);
  });

  // Icons the markup marks .icon-filled, read from the line that carries
  // the class (the list nav adds it with a ternary on the same line).
  function filledIconsUsed() {
    const names = new Set();
    for (const file of markupSources()) {
      for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!line.includes('icon-filled')) continue;
        for (const match of line.matchAll(/\bfa-([a-z0-9-]+)\b/g)) {
          if (!MODIFIER.test(match[1])) names.add(match[1]);
        }
      }
    }
    return names;
  }

  function wrongCodepoints(mapped, sheet) {
    const root = path.dirname(require.resolve(`${ICON_FONT.pkg}/package.json`));
    const tabler = fs.readFileSync(path.join(root, sheet), 'utf8');
    return [...mapped]
      .filter(
        ([, { codepoint, tabler: name }]) =>
          !tabler.includes(`.ti-${name}:before {\n  content: "\\${codepoint}";`)
      )
      .map(([name, { tabler: glyph }]) => `fa-${name} -> ${glyph}`);
  }

  it('uses the codepoint of the Tabler icon each entry names', () => {
    assert.deepStrictEqual(wrongCodepoints(mappedIcons(), ICON_FONT.css), []);
  });

  it('gives every filled icon in the markup a filled glyph', () => {
    const filled = mappedIcons(FILLED_ICONS);
    const missing = [...filledIconsUsed()].filter((name) => !filled.has(name));
    assert.ok(filledIconsUsed().size > 0, 'expected a filled icon in use');
    assert.deepStrictEqual(missing, [], 'add it to global/icons-filled.css');
  });

  it('uses the codepoint of the filled Tabler icon each filled entry names', () => {
    assert.deepStrictEqual(
      wrongCodepoints(mappedIcons(FILLED_ICONS), ICON_FONT.filledCss),
      []
    );
  });

  it('keeps only the icon font faces, pointing at the shared files folder', () => {
    const css = `@font-face {
  font-family: "tabler-icons-300";
  src: url("./fonts/tabler-icons-300.core.woff2?h9d27cf7e") format("woff2");
}
.ti-folder:before {
  content: "\\eaad";
}`;
    const result = rewriteIconFontCss(css);

    assert.deepStrictEqual(result.files, ['tabler-icons-300.core.woff2']);
    assert.match(result.css, /url\(files\/tabler-icons-300\.core\.woff2\)/);
    assert.doesNotMatch(result.css, /\.ti-folder/);
  });

  it('preserves icon face order while dropping queries and unrelated URLs', () => {
    const source = [
      '@font-face{src:url("./fonts/first.woff2?v=1")}',
      '.preview{background:url("./fonts/ignore.svg")}',
      '@font-face{src:url("./fonts/second.woff"),url("./fonts/last.ttf?v=2")}',
    ];
    assert.deepEqual(rewriteIconFontCss(source.join('\n')), {
      files: ['first.woff2', 'second.woff', 'last.ttf'],
      css: '@font-face{src:url(files/first.woff2)}\n@font-face{src:url(files/second.woff),url(files/last.ttf)}',
    });
  });
});
