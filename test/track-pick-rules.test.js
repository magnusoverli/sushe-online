const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');

describe('track pick rules', () => {
  let rules;

  beforeEach(async () => {
    rules = await import('../src/js/utils/track-pick-rules.js');
  });

  const picks = (primaryTrack, secondaryTrack) => ({
    primaryTrack,
    secondaryTrack,
  });

  it('puts an unpicked track in the pressed slot, replacing only that slot', () => {
    assert.deepStrictEqual(
      rules.applyTrackPick(picks('A', 'B'), 'C', 'primary'),
      picks('C', 'B')
    );
    assert.deepStrictEqual(
      rules.applyTrackPick(picks('A', 'B'), 'C', 'secondary'),
      picks('A', 'C')
    );
  });

  it('clears the slot when the track already holds it', () => {
    assert.deepStrictEqual(
      rules.applyTrackPick(picks('A', 'B'), 'A', 'primary'),
      picks('', 'B')
    );
    assert.deepStrictEqual(
      rules.applyTrackPick(picks('A', 'B'), 'B', 'secondary'),
      picks('A', '')
    );
  });

  it('moves a track between slots without swapping', () => {
    assert.deepStrictEqual(
      rules.applyTrackPick(picks('A', 'B'), 'B', 'primary'),
      picks('B', '')
    );
    assert.deepStrictEqual(
      rules.applyTrackPick(picks('A', 'B'), 'A', 'secondary'),
      picks('', 'A')
    );
  });

  it('allows a second pick on its own', () => {
    assert.deepStrictEqual(
      rules.applyTrackPick(picks('', ''), 'B', 'secondary'),
      picks('', 'B')
    );
  });

  it('compares numbered picks by the title they point at', () => {
    const tracks = [{ name: 'One' }, { name: 'Two' }];
    assert.deepStrictEqual(
      rules.applyTrackPick(picks('#2', ''), 'Two', 'secondary', tracks),
      picks('', 'Two')
    );
  });

  it('swaps explicitly, including a single pick', () => {
    assert.deepStrictEqual(
      rules.swapTrackPicks(picks('A', 'B')),
      picks('B', 'A')
    );
    assert.deepStrictEqual(
      rules.swapTrackPicks(picks('A', '')),
      picks('', 'A')
    );
  });

  it('rejects unknown slots', () => {
    assert.throws(() => rules.applyTrackPick(picks('', ''), 'A', 'third'));
  });
});
