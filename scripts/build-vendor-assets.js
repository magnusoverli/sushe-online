const fs = require('node:fs');
const path = require('node:path');
const { contentHash } = require('../utils/static-assets');

const VENDOR_ROOT = path.join(__dirname, '..', 'public', 'vendor');

// Self-hosted web fonts. Each entry names a fontsource package and the
// stylesheets (weights/styles) to include; their @font-face rules are
// combined into public/vendor/fonts/fonts.css. Browsers only download a font
// file when the page uses that family, weight and character range.
const FONT_SOURCES = [
  { pkg: '@fontsource-variable/inter', css: ['wght.css', 'wght-italic.css'] },
  {
    pkg: '@fontsource-variable/eb-garamond',
    css: ['wght.css', 'wght-italic.css'],
  },
  { pkg: '@fontsource-variable/jetbrains-mono', css: ['wght.css'] },
  // Display serif of the Gothic Precision interface.
  {
    pkg: '@fontsource-variable/cormorant-garamond',
    css: ['wght.css', 'wght-italic.css'],
  },
];

const FONT_URL_RE = /url\(\.\/files\/([^)]+)\)/g;

// Tabler's outline icon font (stroke 1.5) and its filled set. Only their
// @font-face rules are kept: the icon codepoints live in
// src/styles/global/icons.css and icons-filled.css, which map the Font
// Awesome classes in the markup onto these glyphs.
const ICON_FONT = {
  pkg: '@tabler/icons-webfont',
  css: 'dist/tabler-icons-300.css',
  filledCss: 'dist/tabler-icons-filled.css',
  fonts: 'dist/fonts',
};

const FONT_FACE_RE = /@font-face\s*{[^}]*}/g;
// Tabler quotes its URLs and appends a cache-busting query, which is dropped.
const ICON_URL_RE = /url\("\.\/fonts\/([^"?]+)[^"]*"\)/g;

// Relative url() references (not data: or absolute URLs) in a stylesheet.
const RELATIVE_URL_RE = /url\((?!data:|[a-z]+:\/\/|\/)([^)'"?#]+)\)/g;

/**
 * Append a content hash to each relative url() in a stylesheet, so font
 * files (cached immutably like all static files) get a new URL whenever
 * their content changes.
 * @param {string} css
 * @param {(ref: string) => Buffer} readReferenced - reads a url() target
 * @returns {string}
 */
function fingerprintCssUrls(css, readReferenced) {
  return css.replace(
    RELATIVE_URL_RE,
    (_match, ref) => `url(${ref}?v=${contentHash(readReferenced(ref))})`
  );
}

function readRelativeTo(dir) {
  return (ref) => fs.readFileSync(path.join(dir, ref));
}

function packageRoot(pkg) {
  return path.dirname(require.resolve(`${pkg}/package.json`));
}

/**
 * Point a fontsource stylesheet's font URLs at the shared files/ folder.
 * @param {string} css
 * @returns {{ css: string, files: string[] }}
 */
function rewriteFontCss(css) {
  const files = [];
  const rewritten = css.replace(FONT_URL_RE, (_match, file) => {
    files.push(file);
    return `url(files/${file})`;
  });
  return { css: rewritten, files };
}

/**
 * Keep only the @font-face rules of the icon font's stylesheet, pointing
 * their URLs at the shared files/ folder.
 * @param {string} css
 * @returns {{ css: string, files: string[] }}
 */
function rewriteIconFontCss(css) {
  const files = [];
  const faces = (css.match(FONT_FACE_RE) || []).map((face) =>
    face.replace(ICON_URL_RE, (_match, file) => {
      files.push(file);
      return `url(files/${file})`;
    })
  );
  return { css: faces.join('\n'), files };
}

function copyFontAwesome() {
  const sourceRoot = packageRoot('@fortawesome/fontawesome-free');
  const outputRoot = path.join(VENDOR_ROOT, 'fontawesome');

  const cssRoot = path.join(outputRoot, 'css');

  fs.rmSync(outputRoot, { force: true, recursive: true });
  fs.mkdirSync(cssRoot, { recursive: true });
  fs.cpSync(
    path.join(sourceRoot, 'webfonts'),
    path.join(outputRoot, 'webfonts'),
    { recursive: true }
  );
  fs.writeFileSync(
    path.join(cssRoot, 'all.min.css'),
    fingerprintCssUrls(
      fs.readFileSync(path.join(sourceRoot, 'css', 'all.min.css'), 'utf8'),
      readRelativeTo(cssRoot)
    )
  );
}

function buildFonts() {
  const outputRoot = path.join(VENDOR_ROOT, 'fonts');
  const filesRoot = path.join(outputRoot, 'files');

  fs.rmSync(outputRoot, { force: true, recursive: true });
  fs.mkdirSync(filesRoot, { recursive: true });

  const sheets = [];
  for (const { pkg, css } of FONT_SOURCES) {
    const sourceRoot = packageRoot(pkg);
    for (const sheet of css) {
      const result = rewriteFontCss(
        fs.readFileSync(path.join(sourceRoot, sheet), 'utf8')
      );
      for (const file of result.files) {
        fs.copyFileSync(
          path.join(sourceRoot, 'files', file),
          path.join(filesRoot, file)
        );
      }
      sheets.push(`/* ${pkg}/${sheet} */\n${result.css.trim()}`);
    }
  }

  const iconRoot = packageRoot(ICON_FONT.pkg);
  for (const sheet of [ICON_FONT.css, ICON_FONT.filledCss]) {
    const icons = rewriteIconFontCss(
      fs.readFileSync(path.join(iconRoot, sheet), 'utf8')
    );
    for (const file of icons.files) {
      fs.copyFileSync(
        path.join(iconRoot, ICON_FONT.fonts, file),
        path.join(filesRoot, file)
      );
    }
    sheets.push(`/* ${ICON_FONT.pkg}/${sheet} */\n${icons.css}`);
  }
  fs.writeFileSync(
    path.join(outputRoot, 'fonts.css'),
    `${fingerprintCssUrls(sheets.join('\n\n'), readRelativeTo(outputRoot))}\n`
  );
}

if (require.main === module) {
  copyFontAwesome();
  buildFonts();
}

module.exports = {
  fingerprintCssUrls,
  rewriteFontCss,
  rewriteIconFontCss,
  FONT_SOURCES,
  ICON_FONT,
};
