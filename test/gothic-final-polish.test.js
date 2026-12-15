/**
 * Gothic Precision final polish: track-number markup, year-group meta,
 * album action sheet head and labels, and the mobile search chips.
 */

const { describe, it } = require('node:test');
const assert = require('node:assert');

describe('renderTrackDisplayHtml', () => {
  it('wraps the #N prefix so it can be set smaller', async () => {
    const { renderTrackDisplayHtml } =
      await import('../src/js/modules/album-display/desktop-layout.js');
    assert.strictEqual(
      renderTrackDisplayHtml('#3 - Song <b>'),
      '<span class="track-number">#3</span> - Song &lt;b&gt;'
    );
  });

  it('escapes text without a track number', async () => {
    const { renderTrackDisplayHtml } =
      await import('../src/js/modules/album-display/desktop-layout.js');
    assert.strictEqual(renderTrackDisplayHtml('A & B'), 'A &amp; B');
    assert.strictEqual(renderTrackDisplayHtml(null), '');
  });
});

describe('year group meta', () => {
  it('renders a count, and a lock glyph only for year groups', async () => {
    const { createGroupMetaHTML } =
      await import('../src/js/modules/list-nav.js');
    const year = createGroupMetaHTML(4, true);
    assert.match(year.count, /sidebar-count[^>]*>4</);
    assert.match(year.lock, /fa-lock/);
    const collection = createGroupMetaHTML(2, false);
    assert.strictEqual(collection.lock, '');
    assert.match(collection.count, />2</);
  });

  it('flags only the locked year sections', async () => {
    const { markLockedYearSections } =
      await import('../src/js/modules/list-nav.js');
    const section = (year) => {
      const attrs = new Set();
      return {
        dataset: { year: String(year) },
        attrs,
        toggleAttribute(name, on) {
          if (on) attrs.add(name);
          else attrs.delete(name);
        },
      };
    };
    const a = section(2024);
    const b = section(2025);
    b.attrs.add('data-year-locked');
    markLockedYearSections([a, b], [2024]);
    assert.ok(a.attrs.has('data-year-locked'));
    assert.ok(!b.attrs.has('data-year-locked'));
  });
});

describe('album action sheet (Gothic)', () => {
  const args = {
    album: {
      album: 'La Brea',
      artist: 'Hesse Kassel',
      release_date: '2025-03-01',
      cover_thumb_url: '/covers/1.jpg',
    },
    hasAnyService: true,
    showSpotifyConnect: false,
    primaryServiceName: 'Spotify',
    showRecommend: true,
  };

  it('uses sentence-case labels and a cover head', async () => {
    const { buildAlbumActionMenuHtml } =
      await import('../src/js/modules/mobile-ui/album-actions-menu-template.js');
    const html = buildAlbumActionMenuHtml({ ...args, gothic: true });
    for (const label of [
      'Edit details',
      'Play album',
      'Move to list',
      'Copy to list',
      'Remove from list',
    ]) {
      assert.ok(html.includes(label), label);
    }
    assert.ok(!html.includes('Move to List...'));
    assert.ok(html.includes('g-sheet-thumb'));
    assert.ok(html.includes('src="/covers/1.jpg"'));
    assert.ok(html.includes('Hesse Kassel · '));
  });

  it('leaves summary regeneration out, even for admins', async () => {
    const { buildAlbumActionMenuHtml } =
      await import('../src/js/modules/mobile-ui/album-actions-menu-template.js');
    const gothic = buildAlbumActionMenuHtml({
      ...args,
      gothic: true,
      isAdmin: true,
    });
    assert.ok(!gothic.includes('regenerate-summary'));
    const classic = buildAlbumActionMenuHtml({ ...args, isAdmin: true });
    assert.ok(classic.includes('regenerate-summary'));
  });

  it('keeps the classic labels and head by default', async () => {
    const { buildAlbumActionMenuHtml } =
      await import('../src/js/modules/mobile-ui/album-actions-menu-template.js');
    const html = buildAlbumActionMenuHtml(args);
    assert.ok(html.includes('Edit Details'));
    assert.ok(html.includes('Move to List...'));
    assert.ok(!html.includes('g-sheet-head'));
  });

  it('shows the same cover as the card', async () => {
    const { buildGothicActionHeadHtml } =
      await import('../src/js/modules/mobile-ui/album-actions-menu-template.js');
    const shamed = buildGothicActionHeadHtml({
      album: 'X',
      artist: 'Y',
      is_disqualified: true,
      cover_thumb_url: '/covers/1.jpg',
    });
    assert.ok(shamed.includes('src="/shame-go-t.gif"'));
    const inline = buildGothicActionHeadHtml({
      album: 'X',
      artist: 'Y',
      cover_image: 'AAAA',
      cover_image_format: 'JPEG',
      cover_thumb_url: '/covers/1.jpg',
    });
    assert.ok(inline.includes('src="data:image/JPEG;base64,AAAA"'));
  });

  it('escapes the head text', async () => {
    const { buildGothicActionHeadHtml } =
      await import('../src/js/modules/mobile-ui/album-actions-menu-template.js');
    const html = buildGothicActionHeadHtml({ album: '<i>', artist: 'A & B' });
    assert.ok(html.includes('&lt;i&gt;'));
    assert.ok(html.includes('A &amp; B'));
  });
});

describe('mobile search chips (Gothic)', () => {
  it('marks selected fields and keeps artist & album fixed on', async () => {
    const { searchFieldChipsHtml } =
      await import('../src/js/modules/mobile-album-search.js');
    const html = searchFieldChipsHtml(['notes']);
    assert.match(html, /is-fixed">Artist &amp; album/);
    assert.match(html, /is-on" data-search-chip="notes" aria-pressed="true"/);
    assert.match(html, /data-search-chip="tracks" aria-pressed="false"/);
  });

  it('labels the result count', async () => {
    const { resultCountHtml } =
      await import('../src/js/modules/mobile-album-search-results.js');
    assert.match(resultCountHtml(1), />1 result</);
    assert.match(resultCountHtml(3), />3 results</);
  });
});

describe('year lock refresh', () => {
  it('tells the sidebar whenever locks change', async () => {
    const { createYearLockStatusRefresh } =
      await import('../src/js/modules/year-lock-status-refresh.js');
    let notified = 0;
    const { refreshLockedYearStatus } = createYearLockStatusRefresh({
      doc: {},
      win: {},
      invalidateLockedYearsCache() {},
      getListMetadata: () => null,
      getCurrentListId: () => null,
      onLocksChanged: () => notified++,
    });
    await refreshLockedYearStatus(2024);
    assert.strictEqual(notified, 1);
  });
});
