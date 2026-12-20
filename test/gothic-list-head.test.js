const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');

describe('gothic list head', () => {
  let mod;

  beforeEach(async () => {
    mod = await import('../src/js/modules/album-display/gothic-list-head.js');
  });

  it('builds the eyebrow from year, main status and count', () => {
    assert.deepStrictEqual(
      mod.gothicListEyebrowParts({ year: 2025, isMain: true, count: 7 }),
      ['2025', 'Main list', '7 albums']
    );
    assert.deepStrictEqual(mod.gothicListEyebrowParts({ count: 1 }), [
      '1 album',
    ]);
    assert.deepStrictEqual(
      mod.gothicListEyebrowParts({
        year: 2025,
        details: ['7 lists'],
        count: 3,
      }),
      ['2025', '7 lists', '3 albums']
    );
  });

  it('escapes the list name and offers the list actions', () => {
    const html = mod.renderGothicListHead({
      name: '<b>Best</b> & "worst"',
      count: 2,
    });
    assert.ok(html.includes('&lt;b&gt;Best&lt;/b&gt; &amp; &quot;worst&quot;'));
    assert.match(html, /data-g-columns-slot/);
    assert.match(html, /data-g-list-menu/);
    assert.match(html, /data-g-add-album/);
    assert.match(html, /class="g-rule g-list-head-rule"/);
  });

  it('can leave out Add album', () => {
    const html = mod.renderGothicListHead({ name: 'x', canAdd: false });
    assert.doesNotMatch(html, /data-g-add-album/);
  });

  it('refreshes the eyebrow count of a head already in the page', () => {
    const eyebrow = { innerHTML: 'old' };
    const root = {
      querySelector: (sel) => (sel === '.g-list-head-eyebrow' ? eyebrow : null),
    };
    assert.strictEqual(
      mod.refreshGothicListEyebrow(root, { year: 2024, count: 3 }),
      true
    );
    assert.match(eyebrow.innerHTML, /2024/);
    assert.match(eyebrow.innerHTML, /3 albums/);
    assert.strictEqual(
      mod.refreshGothicListEyebrow({ querySelector: () => null }, { count: 1 }),
      false
    );
    assert.strictEqual(mod.refreshGothicListEyebrow(null, { count: 1 }), false);
  });

  it('can leave out the list menu and Add album', () => {
    const html = mod.renderGothicListHead({
      name: 'Recommendations',
      canMenu: false,
      canAdd: false,
    });
    assert.doesNotMatch(html, /data-g-list-menu/);
    assert.doesNotMatch(html, /data-g-add-album/);
  });

  it('turns the column toggle into a hexagonal icon button', () => {
    const attrs = {};
    const button = {
      className: 'column-toggle-btn absolute',
      innerHTML: '',
      setAttribute: (name, value) => (attrs[name] = value),
    };
    mod.adoptColumnsButton(button);
    assert.strictEqual(
      button.className,
      'column-toggle-btn g-btn g-btn-quiet g-btn-hex g-list-head-columns'
    );
    assert.match(button.innerHTML, /^<svg class="g-icon"/);
    assert.doesNotMatch(button.innerHTML, /Columns/);
    assert.strictEqual(attrs['aria-label'], 'Columns');
  });

  it('sizes the rank and track columns for Gothic Precision', async () => {
    const { computeGridTemplate, getAllColumns } =
      await import('../src/js/modules/column-config.js');
    const cols = getAllColumns().filter((c) =>
      ['position', 'cover', 'track'].includes(c.id)
    );
    assert.strictEqual(
      computeGridTemplate(cols),
      '24px 64px minmax(86px, 1fr)'
    );
  });

  it('marks mobile track rows on editable and read-only cards', async () => {
    const { renderMobileAlbumCard } =
      await import('../src/js/modules/album-display/mobile-layout.js');
    const data = { albumName: 'A', artist: 'B', primaryTrackDisplay: 'One' };
    for (const editable of [true, false]) {
      const { html } = renderMobileAlbumCard(data, 0, {
        editable,
        includeTracks: true,
      });
      assert.strictEqual(
        (html.match(/class="mobile-track-row /g) || []).length,
        2
      );
    }
  });
});
