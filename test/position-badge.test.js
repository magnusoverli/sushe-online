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
    assert.deepStrictEqual(getPositionBadgeColor(1), {
      border: 'var(--medal-gold)',
      ink: 'var(--medal-gold)',
    });
    assert.strictEqual(getPositionBadgeColor(2).border, 'var(--medal-silver)');
    assert.strictEqual(getPositionBadgeColor(3).border, 'var(--medal-bronze)');
  });

  it('falls back to the control edge for ranks beyond 3 and for nullish', () => {
    for (const p of [4, 99, null, undefined]) {
      assert.strictEqual(
        getPositionBadgeColor(p).border,
        'var(--control-edge)'
      );
      assert.strictEqual(getPositionBadgeColor(p).ink, 'var(--text-ornament)');
    }
  });
});
