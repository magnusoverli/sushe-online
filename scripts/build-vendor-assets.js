const fs = require('node:fs');
const path = require('node:path');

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
  { pkg: '@fontsource/cinzel', css: ['400.css', '600.css'] },
];

const FONT_URL_RE = /url\(\.\/files\/([^)]+)\)/g;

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

function copyFontAwesome() {
  const sourceRoot = packageRoot('@fortawesome/fontawesome-free');
  const outputRoot = path.join(VENDOR_ROOT, 'fontawesome');

  fs.rmSync(outputRoot, { force: true, recursive: true });
  fs.mkdirSync(path.join(outputRoot, 'css'), { recursive: true });
  fs.copyFileSync(
    path.join(sourceRoot, 'css', 'all.min.css'),
    path.join(outputRoot, 'css', 'all.min.css')
  );
  fs.cpSync(
    path.join(sourceRoot, 'webfonts'),
    path.join(outputRoot, 'webfonts'),
    { recursive: true }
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
  fs.writeFileSync(
    path.join(outputRoot, 'fonts.css'),
    `${sheets.join('\n\n')}\n`
  );
}

if (require.main === module) {
  copyFontAwesome();
  buildFonts();
}

module.exports = { rewriteFontCss, FONT_SOURCES };
