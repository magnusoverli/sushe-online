const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');

describe('now-playing equaliser', () => {
  let module;

  beforeEach(async () => {
    module = await import('../src/js/utils/now-playing-eq.js');
  });

  it('matches stored titles to decorated service titles', () => {
    assert.ok(module.trackTitlesMatch('Solitude', 'Solitude - 2009 Remaster'));
    assert.ok(module.trackTitlesMatch('Orchid', 'Orchid (Live)'));
    assert.ok(module.trackTitlesMatch("Don't Stop", 'Dont Stop'));
    assert.ok(!module.trackTitlesMatch('Solitude', 'Sweet Leaf'));
    assert.ok(!module.trackTitlesMatch('', 'Sweet Leaf'));
  });

  it('renders hidden by default and visible for a given state', () => {
    assert.match(module.renderNowPlayingEq(), /class="np-eq"/);
    assert.match(
      module.renderNowPlayingEq('paused'),
      /np-eq--on np-eq--paused/
    );
    assert.strictEqual(
      (module.renderNowPlayingEq().match(/<i><\/i>/g) || []).length,
      3
    );
  });
});
