const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

describe('mobile compositing styles', () => {
  const css = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'styles', 'app.css'),
    'utf8'
  );

  it('keeps the app header out of sticky viewport compositing', () => {
    assert.doesNotMatch(
      css,
      /\.app-layout\s*>\s*header\s*\{[^}]*position:\s*sticky/s
    );
  });

  it('keeps the edge strip invisible and out of the tap path in iOS standalone mode', () => {
    assert.match(css, /\.ios-status-bar-edge\s*\{\s*display: none;\s*\}/);
    const strip = css.match(
      /@supports \(-webkit-touch-callout: none\)\s*\{\s*@media \(display-mode: standalone\)\s*\{\s*\.ios-status-bar-edge\s*\{([^}]*)\}/
    );
    assert.ok(strip, 'expected a strip scoped to the installed iOS app');
    assert.match(strip[1], /position: fixed;/);
    assert.match(strip[1], /background-clip: text;/);
    assert.match(strip[1], /pointer-events: none;/);
  });

  it('positions toasts below the iPhone safe area', () => {
    assert.match(
      css,
      /\.toast\s*\{[^}]*top:\s*calc\(5rem \+ env\(safe-area-inset-top, 0px\)\);/s
    );
    assert.match(css, /\.toast\s*\{[^}]*z-index:\s*var\(--z-toast, 10050\);/s);
  });
});
