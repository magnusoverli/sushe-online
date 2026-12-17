const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');

// Regression guard for the mobile album-action sheet XSS (MARKUP-7): album and
// artist are interpolated into an innerHTML string, so they must be escaped.
describe('buildAlbumActionMenuHtml — escaping', () => {
  let buildAlbumActionMenuHtml;

  beforeEach(async () => {
    const mod =
      await import('../src/js/modules/mobile-ui/album-actions-menu-template.js');
    buildAlbumActionMenuHtml = mod.buildAlbumActionMenuHtml;
  });

  const baseArgs = {
    hasAnyService: false,
    showSpotifyConnect: false,
    primaryServiceName: 'Spotify',
    showRecommend: false,
  };

  it('escapes a script-injection album title and artist', () => {
    const html = buildAlbumActionMenuHtml({
      ...baseArgs,
      album: { album: '<script>alert(1)</script>', artist: 'A & B' },
    });
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(html.includes('A &amp; B'));
    assert.ok(!html.includes('<script>alert(1)</script>'));
  });

  it('leaves an ordinary album title intact', () => {
    const html = buildAlbumActionMenuHtml({
      ...baseArgs,
      album: { album: 'Abbey Road', artist: 'The Beatles' },
    });
    assert.ok(html.includes('Abbey Road'));
    assert.ok(html.includes('The Beatles'));
  });
});

// Regenerating a summary spends API credit, so the entry is admin-only. The
// mobile sheet gates by interpolation, not by a post-render .hidden toggle —
// a non-admin's markup must not contain the button at all.
describe('buildAlbumActionMenuHtml — admin gating', () => {
  let buildAlbumActionMenuHtml;

  beforeEach(async () => {
    const mod =
      await import('../src/js/modules/mobile-ui/album-actions-menu-template.js');
    buildAlbumActionMenuHtml = mod.buildAlbumActionMenuHtml;
  });

  const args = {
    album: { album: 'Reign in Blood', artist: 'Slayer' },
    hasAnyService: false,
    showSpotifyConnect: false,
    primaryServiceName: '',
    showRecommend: false,
  };

  it('offers regenerate-summary to an admin', () => {
    const html = buildAlbumActionMenuHtml({ ...args, isAdmin: true });
    assert.ok(html.includes('data-action="regenerate-summary"'));
  });

  it('withholds it from a non-admin', () => {
    const html = buildAlbumActionMenuHtml({ ...args, isAdmin: false });
    assert.ok(!html.includes('regenerate-summary'));
  });

  it('defaults to withholding it when the flag is omitted', () => {
    const html = buildAlbumActionMenuHtml(args);
    assert.ok(!html.includes('regenerate-summary'));
  });
});

describe('buildAlbumActionMenuHtml — disqualification action', () => {
  it('uses the current eligibility state and owner gate', async () => {
    const { buildAlbumActionMenuHtml } =
      await import('../src/js/modules/mobile-ui/album-actions-menu-template.js');
    const args = {
      album: { album: 'Album', artist: 'Artist', is_disqualified: true },
      hasAnyService: false,
      showSpotifyConnect: false,
      primaryServiceName: '',
      showRecommend: false,
    };

    const ownerHtml = buildAlbumActionMenuHtml({
      ...args,
      showDisqualificationAction: true,
    });
    const readOnlyHtml = buildAlbumActionMenuHtml(args);

    assert.match(ownerHtml, /data-action="disqualification"/);
    assert.match(ownerHtml, /Restore ranking eligibility/);
    assert.doesNotMatch(readOnlyHtml, /data-action="disqualification"/);
  });
});

describe('buildAlbumActionMenuHtml — pick tracks', () => {
  it('offers Pick tracks right after Edit details in both interfaces', async () => {
    const { buildAlbumActionMenuHtml } =
      await import('../src/js/modules/mobile-ui/album-actions-menu-template.js');
    for (const gothic of [false, true]) {
      const html = buildAlbumActionMenuHtml({
        album: { album: 'A', artist: 'B' },
        hasAnyService: false,
        showSpotifyConnect: false,
        primaryServiceName: 'Spotify',
        showRecommend: false,
        gothic,
      });
      const edit = html.indexOf('data-action="edit"');
      const pick = html.indexOf('data-action="pick-tracks"');
      assert.ok(edit >= 0 && pick > edit);
      assert.ok(html.indexOf('data-action="play-toggle"') > pick);
      assert.match(html, gothic ? /Pick tracks/ : /Pick Tracks/);
    }
  });
});
