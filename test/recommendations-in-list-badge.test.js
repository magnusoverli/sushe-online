/**
 * The "in your lists" indicator on recommendation rows sits with the other
 * row indicators (summary, recommendation, taxonomy), not over the cover.
 */

const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) =>
  fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

describe('in-user-lists indicator on recommendations', () => {
  it('is rendered in the album cell and the mobile rail, not the cover', () => {
    const js = read('src/js/modules/recommendations.js');
    assert.doesNotMatch(js, /coverExtraHtml:\s*inUserListsBadgeHtml/);
    assert.match(
      js,
      /renderDesktopAlbumCell\(albumData, \{\s*badgesHtml: inUserListsBadgeHtml/
    );
    assert.match(js, /class="rec-mcard-rail">\$\{inUserListsBadgeHtml\}/);
  });

  it('is a bare icon, never an absolutely placed disc', () => {
    const css = read('src/styles/global/album-badges.css');
    const rules = css.match(/\.in-user-lists-badge[^{]*\{[^}]*\}/g) || [];
    assert.ok(rules.length > 0);
    for (const rule of rules) {
      assert.doesNotMatch(rule, /position:\s*absolute/);
      assert.doesNotMatch(rule, /border-radius:\s*50%/);
    }
  });

  it('takes its Gothic colour from the shared badge tokens', () => {
    assert.match(
      read('src/styles/gothic/foundation.css'),
      /--g-badge-in-lists:/
    );
    assert.match(
      read('src/styles/gothic/album-table.css'),
      /\.album-badge-strip \.in-user-lists-badge \{\s*color: var\(--g-badge-in-lists\)/
    );
  });
});
