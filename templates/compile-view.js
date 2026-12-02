/**
 * Compile an EJS view from views/ once at startup.
 *
 * views/*.ejs hold pages (full documents, plus the auth page bodies that
 * render into layout.ejs); templates/*.js hold reusable components and the
 * glue that renders views.
 */
const fs = require('fs');
const path = require('path');
const ejs = require('ejs');

const VIEWS_DIR = path.join(__dirname, '../views');

/**
 * @param {string} fileName - file name inside views/, e.g. 'layout.ejs'
 * @returns {(data?: object) => string}
 */
function compileView(fileName) {
  const filePath = path.join(VIEWS_DIR, path.basename(fileName));
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed views/ directory, basename only
  const source = fs.readFileSync(filePath, 'utf8');
  return ejs.compile(source, { filename: fileName, cache: true });
}

module.exports = { compileView, VIEWS_DIR };
