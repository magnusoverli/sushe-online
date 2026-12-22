const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { POSITION_POINTS, getPositionPoints } = require('../utils/scoring');

describe('position scoring', () => {
  it('awards decreasing points for the first 40 positions', () => {
    const scores = [
      60, 54, 50, 46, 43, 40, 38, 36, 34, 32, 30, 29, 28, 27, 26, 25, 24, 23,
      22, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3,
      2, 1,
    ];
    assert.equal(Object.keys(POSITION_POINTS).length, scores.length);
    scores.forEach((score, index) => {
      assert.equal(
        getPositionPoints(index + 1),
        score,
        `Position ${index + 1}`
      );
    });
  });

  it('uses zero or the caller’s fallback outside the scoring range', () => {
    for (const position of [-1, 0, 41, 100]) {
      assert.equal(getPositionPoints(position), 0);
      assert.equal(getPositionPoints(position, null), null);
    }
    assert.equal(getPositionPoints(40, null), 1);
  });
});
