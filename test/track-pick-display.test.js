const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');

function data(overrides = {}) {
  return {
    primaryTrack: 'Into the Void',
    primaryTrackDisplay: '#8 - Into the Void',
    primaryTrackName: 'Into the Void',
    primaryTrackDuration: '06:12',
    secondaryTrack: 'Solitude',
    secondaryTrackDisplay: '#7 - Solitude',
    secondaryTrackName: 'Solitude',
    secondaryTrackDuration: '05:02',
    ...overrides,
  };
}

const NO_PRIMARY = {
  primaryTrack: '',
  primaryTrackDisplay: '',
  primaryTrackName: '',
  primaryTrackDuration: '',
};
const NO_SECONDARY = {
  secondaryTrack: '',
  secondaryTrackDisplay: '',
  secondaryTrackName: '',
  secondaryTrackDuration: '',
};

describe('desktop track cell', () => {
  let renderDesktopTracks;

  beforeEach(async () => {
    ({ renderDesktopTracks } =
      await import('../src/js/modules/album-display/desktop-layout.js'));
  });

  it('marks each line for the now-playing equaliser', () => {
    const html = renderDesktopTracks(data(), true);
    assert.match(
      html,
      /data-pick-line="primary" data-pick-title="Into the Void"/
    );
    assert.match(html, /data-pick-line="secondary" data-pick-title="Solitude"/);
    assert.strictEqual((html.match(/class="np-eq"/g) || []).length, 2);
  });

  it('offers a hover swap only for an owner with two picks', () => {
    assert.match(renderDesktopTracks(data(), true), /data-track-swap/);
    assert.doesNotMatch(renderDesktopTracks(data(), false), /data-track-swap/);
    assert.doesNotMatch(
      renderDesktopTracks(data(NO_SECONDARY), true),
      /data-track-swap/
    );
  });

  it('shows a second pick on its own', () => {
    const html = renderDesktopTracks(data(NO_PRIMARY), true);
    assert.doesNotMatch(html, /data-pick-line="primary"/);
    assert.match(html, /data-pick-line="secondary"/);
    assert.doesNotMatch(html, /Pick track/);
  });

  it('invites a pick when there is none', () => {
    const empty = data({ ...NO_PRIMARY, ...NO_SECONDARY });
    assert.match(renderDesktopTracks(empty, true), />Pick track</);
    assert.strictEqual(renderDesktopTracks(empty, false), '');
  });
});

describe('mobile card track lines', () => {
  let renderMobileTracks;

  beforeEach(async () => {
    ({ renderMobileTracks } =
      await import('../src/js/modules/album-display/mobile-tracks.js'));
  });

  const line = (html, prefix) =>
    html.match(
      new RegExp(`<div class="[^"]*"[^>]*data-pick-line="${prefix}"[^>]*>`)
    )[0];

  it('plays picked lines and marks them for the equaliser', () => {
    const html = renderMobileTracks(data(), { editable: true });
    assert.match(line(html, 'primary'), /data-track-play-btn="true"/);
    assert.match(line(html, 'secondary'), /data-pick-title="Solitude"/);
  });

  it('turns the empty I line into a Pick track prompt for owners', () => {
    const empty = data({ ...NO_PRIMARY, ...NO_SECONDARY });
    const html = renderMobileTracks(empty, { editable: true });
    assert.match(line(html, 'primary'), /data-track-pick-prompt="true"/);
    assert.match(html, />Pick track</);
    assert.match(line(html, 'secondary'), /invisible/);
    const readonly = renderMobileTracks(empty, { editable: false });
    assert.doesNotMatch(readonly, /Pick track/);
  });

  it('keeps a lone second pick in place with an invisible I line', () => {
    const html = renderMobileTracks(data(NO_PRIMARY), { editable: true });
    assert.match(line(html, 'primary'), /invisible/);
    assert.doesNotMatch(line(html, 'primary'), /data-track-pick-prompt="true"/);
    assert.match(line(html, 'secondary'), /data-track-play-btn="true"/);
  });
});
