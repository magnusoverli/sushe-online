const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');

// The mobile rank badge color contract must be identical for initial render and
// for the drag-reorder recolor (POS-1), so both import this one module.
describe('position-badge color contract', () => {
  let getPositionBadgeColor;

  beforeEach(async () => {
    const mod =
      await import('../src/js/modules/album-display/position-badge.js');
    getPositionBadgeColor = mod.getPositionBadgeColor;
  });

  it('returns gold/silver/bronze medal tokens for ranks 1-3, without glow', () => {
    assert.strictEqual(getPositionBadgeColor(1), 'var(--medal-gold)');
    assert.strictEqual(getPositionBadgeColor(2), 'var(--medal-silver)');
    assert.strictEqual(getPositionBadgeColor(3), 'var(--medal-bronze)');
  });

  it('falls back to the ornament color for ranks beyond 3 and for nullish', () => {
    for (const p of [4, 99, null, undefined]) {
      assert.strictEqual(getPositionBadgeColor(p), 'var(--text-ornament)');
    }
  });
});
