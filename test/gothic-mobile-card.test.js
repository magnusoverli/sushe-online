const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

let renderMobileAlbumCard;
let getMobileTrackLabel;
let processTrackPick;
let createTapGuard;
let attachMobileMenuZone;
let MENU_TAP_MAX_MS;
let renderMobilePositionBadge;
let buildGothicActionHeadHtml;

before(async () => {
  ({ renderMobileAlbumCard } =
    await import('../src/js/modules/album-display/mobile-layout.js'));
  ({ getMobileTrackLabel } =
    await import('../src/js/modules/album-display/mobile-tracks.js'));
  ({ processTrackPick } =
    await import('../src/js/modules/album-display/album-data.js'));
  ({ createTapGuard, attachMobileMenuZone } =
    await import('../src/js/modules/album-display/mobile-menu-zone.js'));
  ({ MENU_TAP_MAX_MS } = await import('../src/js/modules/mobile-gestures.js'));
  ({ renderMobilePositionBadge } =
    await import('../src/js/modules/album-display/render-parts.js'));
  ({ buildGothicActionHeadHtml } =
    await import('../src/js/modules/mobile-ui/album-actions-menu-template.js'));
});

function album(overrides = {}) {
  return {
    position: 2,
    albumName: 'Sidera',
    artist: 'Miserere Luminis',
    releaseDate: '06/03/2026',
    country: 'Canada',
    genre1: 'Atmospheric Black Metal',
    genre2: 'Post-Metal',
    primaryTrack: 'Aux bras',
    primaryTrackDisplay: '#3 - Aux bras',
    primaryTrackName: 'Aux bras',
    primaryTrackDuration: '09:40',
    secondaryTrack: 'Dans la voie',
    secondaryTrackDisplay: '#5 - Dans la voie',
    secondaryTrackName: 'Dans la voie',
    secondaryTrackDuration: '08:30',
    availability: ['spotify', 'tidal'],
    availabilityLinks: [],
    coverThumbUrl: '/cover.jpg',
    ...overrides,
  };
}

function gothic(data, options = {}) {
  return renderMobileAlbumCard(data, 1, {
    layout: 'gothic',
    editable: true,
    includeTracks: true,
    badgeHTML: '<div class="summary-badge summary-badge-mobile"></div>',
    badgeState: 'state',
    ...options,
  });
}

const count = (html, pattern) => (html.match(pattern) || []).length;

describe('Gothic phone card', () => {
  it('is 120px and keeps every in-place update hook exactly once', () => {
    const card = gothic(album());
    assert.equal(card.wrapperClassName, 'album-card-wrapper h-[120px]');
    assert.match(card.className, /album-card album-row relative h-\[120px\]/);
    for (const hook of [
      /data-field="album-mobile-title"/g,
      /data-field="artist-mobile-text"/g,
      /data-field="country-mobile-text"/g,
      /data-field="genre-mobile-text"/g,
      /class="release-date-display/g,
      /data-mobile-album-badges/g,
      /data-field="track-mobile-text"/g,
      /data-field="secondary-track-mobile-text"/g,
      /data-position-element="true"/g,
      /data-album-menu-btn/g,
    ]) {
      assert.equal(count(card.html, hook), 1, String(hook));
    }
  });

  it('puts the date before the country and leaves service chips out', () => {
    const { html } = gothic(album());
    const meta = html.match(/<div class="g-mcard-meta">.*?<\/div>/s)[0];
    assert.ok(meta.indexOf('06/03/2026') < meta.indexOf('Canada'));
    assert.doesNotMatch(html, /album-availability/);
    assert.match(html, /Atmospheric Black Metal \/ Post-Metal/);
  });

  it('shows plain track names with durations', () => {
    const { html } = gothic(album());
    assert.match(html, />Aux bras<\/span>/);
    assert.match(html, />Dans la voie<\/span>/);
    assert.doesNotMatch(html, /#3 - /);
    assert.match(html, /\(09:40\)/);
  });

  it('keeps the icons in their own rail, not in the title row', () => {
    const { html } = gothic(album());
    const titleRow = html.match(/<div data-mobile-title-row.*?<\/h3>/s)[0];
    assert.doesNotMatch(titleRow, /summary-badge/);
    assert.match(
      html,
      /data-mobile-album-badges data-badge-state="state" class="g-mcard-rail"><div class="summary-badge/
    );
  });

  it('makes the title block a menu zone only for owners', () => {
    assert.match(gothic(album()).html, /data-album-menu-zone/);
    const readonly = gothic(album(), { editable: false });
    assert.doesNotMatch(
      readonly.html,
      /data-album-menu-zone|data-album-menu-btn/
    );
    assert.doesNotMatch(readonly.html, /data-track-play-btn/);
  });

  it('leaves the classic card as it was', () => {
    const classic = renderMobileAlbumCard(album(), 1, {
      editable: true,
      includeTracks: true,
    });
    assert.equal(classic.wrapperClassName, 'album-card-wrapper h-[145px]');
    assert.match(classic.html, /#3 - Aux bras/);
    assert.match(classic.html, /album-availability--mobile/);
    assert.doesNotMatch(classic.html, /g-mcard|data-album-menu-zone/);
  });
});

describe('track labels', () => {
  it('returns the bare name for Gothic and the numbered display otherwise', () => {
    assert.equal(getMobileTrackLabel('#4 - Song', 'Song'), '#4 - Song');
    assert.equal(
      getMobileTrackLabel('#4 - Song', 'Song', { plainNames: true }),
      'Song'
    );
    assert.equal(getMobileTrackLabel('', 'Song', { plainNames: true }), '');
    assert.equal(
      getMobileTrackLabel('Song', undefined, { plainNames: true }),
      'Song'
    );
  });

  it('processTrackPick reports the name next to the display', () => {
    const deps = {
      getTrackName: (t) => t.name,
      getTrackLength: (t) => t.length,
      formatTrackTime: () => '4:56',
    };
    const tracks = [{ name: 'Intro' }, { name: 'Inseverable' }];
    assert.deepEqual(
      [processTrackPick('Inseverable', tracks, deps)].map(
        ({ display, name }) => ({ display, name })
      ),
      [{ display: '#2 - Inseverable', name: 'Inseverable' }]
    );
    assert.equal(processTrackPick('3', null, deps).name, 'Track 3');
    assert.equal(processTrackPick('5. Burden', null, deps).name, 'Burden');
    assert.equal(processTrackPick('', null, deps).name, '');
  });
});

describe('menu tap guard', () => {
  function clock() {
    let now = 0;
    return { now: () => now, advance: (ms) => (now += ms) };
  }

  it('accepts a quick tap even when the browser delays the click', () => {
    const c = clock();
    const guard = createTapGuard({ now: c.now });
    guard.start(10, 10);
    c.advance(120);
    guard.move(14, 12);
    guard.end();
    c.advance(350);
    assert.equal(guard.isTap(), true);
  });

  it('rejects a press held towards the drag delay', () => {
    const c = clock();
    const guard = createTapGuard({ now: c.now });
    guard.start(10, 10);
    c.advance(MENU_TAP_MAX_MS);
    guard.end();
    assert.equal(guard.isTap(), false);
  });

  it('rejects a moved finger, then forgets the touch', () => {
    const c = clock();
    const guard = createTapGuard({ now: c.now });
    guard.start(10, 10);
    guard.move(10, 40);
    guard.end();
    assert.equal(guard.isTap(), false);
    assert.equal(guard.isTap(), true, 'a later mouse click still opens');
  });

  it('lets independent clicks through after a scroll with no click', () => {
    const guard = createTapGuard();
    for (const event of [{ pointerType: 'mouse' }, { detail: 0 }]) {
      guard.start(10, 10);
      guard.end({ clientX: 10, clientY: 50 });
      assert.equal(guard.isTap(event), true);
    }
  });

  function fakeZone() {
    const listeners = {};
    return {
      listeners,
      addEventListener(type, fn, options) {
        listeners[type] = { fn, options };
      },
    };
  }

  function click(target = { closest: () => null }) {
    return {
      target,
      prevented: false,
      stopped: false,
      preventDefault() {
        this.prevented = true;
      },
      stopPropagation() {
        this.stopped = true;
      },
    };
  }

  it('never stops touch events, so touch-and-hold still reaches Sortable', () => {
    const zone = fakeZone();
    assert.equal(
      attachMobileMenuZone(zone, () => {}),
      true
    );
    assert.deepEqual(zone.listeners.touchstart.options, { passive: true });
    assert.deepEqual(zone.listeners.touchmove.options, { passive: true });
    let stopped = false;
    zone.listeners.touchstart.fn({
      touches: [{ clientX: 0, clientY: 0 }],
      stopPropagation: () => (stopped = true),
    });
    assert.equal(stopped, false);
  });

  it('opens on a tap and ignores taps on links and buttons or after a hold', () => {
    const c = clock();
    const zone = fakeZone();
    let opened = 0;
    attachMobileMenuZone(zone, () => opened++, { now: c.now });
    const touch = { touches: [{ clientX: 5, clientY: 5 }] };

    zone.listeners.touchstart.fn(touch);
    zone.listeners.touchend.fn({});
    const tap = click();
    zone.listeners.click.fn(tap);
    assert.equal(opened, 1);
    assert.equal(tap.prevented, true);
    assert.equal(tap.stopped, true);

    const nested = click({ closest: () => ({}) });
    zone.listeners.click.fn(nested);
    assert.equal(nested.stopped, false);
    assert.equal(opened, 1);

    zone.listeners.touchstart.fn(touch);
    c.advance(400);
    zone.listeners.touchend.fn({});
    zone.listeners.click.fn(click());
    assert.equal(opened, 1);
  });

  it('forgets a cancelled touch before the next click', () => {
    const c = clock();
    const zone = fakeZone();
    let opened = 0;
    attachMobileMenuZone(zone, () => opened++, { now: c.now });
    zone.listeners.touchstart.fn({ touches: [{ clientX: 0, clientY: 0 }] });
    zone.listeners.touchmove.fn({ touches: [{ clientX: 0, clientY: 50 }] });
    zone.listeners.touchcancel.fn();
    c.advance(400);
    zone.listeners.click.fn(click());
    assert.equal(opened, 1);
  });

  it('does nothing without a zone', () => {
    assert.equal(
      attachMobileMenuZone(null, () => {}),
      false
    );
  });
});

describe('Gothic rank and sheet', () => {
  it('exposes the medal ink for the bare rank numeral', () => {
    assert.match(
      renderMobilePositionBadge(1),
      /--rank-ink: var\(--medal-gold\)/
    );
    assert.match(
      renderMobilePositionBadge(7),
      /--rank-ink: var\(--text-ornament\)/
    );
  });

  it('shows the service chips in the album sheet head', () => {
    const html = buildGothicActionHeadHtml({
      album: 'Sidera',
      artist: 'Miserere Luminis',
      availability: ['spotify'],
      availability_links: [],
    });
    assert.match(html, /album-availability album-availability--mobile/);
    assert.doesNotMatch(
      buildGothicActionHeadHtml({ album: 'X', artist: 'Y' }),
      /album-availability/
    );
  });
});
