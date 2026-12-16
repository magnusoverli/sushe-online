const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  createRateBudget,
  RateBudgetExceededError,
} = require('../utils/rate-budget');

function clock() {
  let now = 0;
  const timers = new Map();
  let id = 0;
  return {
    now: () => now,
    setTimeout(fn, delay) {
      timers.set(++id, { fn, at: now + delay });
      return id;
    },
    clearTimeout(key) {
      timers.delete(key);
    },
    get pending() {
      return timers.size;
    },
    async advance(ms) {
      const target = now + ms;
      for (;;) {
        const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > target) break;
        now = next[1].at;
        timers.delete(next[0]);
        next[1].fn();
        await new Promise((resolve) => setImmediate(resolve));
      }
      now = target;
    },
  };
}

describe('rate budget', () => {
  it('grants up to the limit at once, then refuses when the wait is too long', async () => {
    const time = clock();
    const budget = createRateBudget({
      name: 'iTunes',
      limit: 2,
      windowMs: 60000,
      ...time,
    });
    await budget.acquire();
    await budget.acquire();
    await assert.rejects(budget.acquire({ maxWaitMs: 2000 }), (error) => {
      assert.ok(error instanceof RateBudgetExceededError);
      assert.equal(error.status, 503);
      assert.equal(error.code, 'PROVIDER_BUSY');
      assert.equal(error.retryAfterMs, 60000);
      return true;
    });
  });

  it('waits for the next slot when it frees up within maxWaitMs', async () => {
    const time = clock();
    const budget = createRateBudget({
      name: 'iTunes',
      limit: 1,
      windowMs: 1000,
      ...time,
    });
    await budget.acquire();
    await time.advance(500);
    let granted = false;
    const waiting = budget
      .acquire({ maxWaitMs: 600 })
      .then(() => (granted = true));
    await time.advance(499);
    assert.equal(granted, false);
    await time.advance(1);
    await waiting;
    assert.equal(granted, true);
    // The promised slot counts against the window, so the next caller waits
    // for the window after it.
    await assert.rejects(budget.acquire({ maxWaitMs: 999 }), {
      code: 'PROVIDER_BUSY',
    });
  });

  it('gives back a promised slot when its caller aborts', async () => {
    const time = clock();
    const budget = createRateBudget({
      name: 'iTunes',
      limit: 1,
      windowMs: 1000,
      ...time,
    });
    await budget.acquire();
    const controller = new AbortController();
    const waiting = budget.acquire({
      maxWaitMs: 1000,
      signal: controller.signal,
    });
    controller.abort(new Error('gone'));
    await assert.rejects(waiting, /gone/);
    assert.equal(time.pending, 0);
    await time.advance(1000);
    await budget.acquire();
  });

  it('frees slots as the window slides', async () => {
    const time = clock();
    const budget = createRateBudget({
      name: 'iTunes',
      limit: 2,
      windowMs: 1000,
      ...time,
    });
    await budget.acquire();
    await time.advance(400);
    await budget.acquire();
    await time.advance(600);
    await budget.acquire();
    await assert.rejects(budget.acquire(), { code: 'PROVIDER_BUSY' });
  });

  it('rejects a non-positive limit', () => {
    assert.throws(
      () => createRateBudget({ name: 'x', limit: 0, windowMs: 1 }),
      TypeError
    );
  });
});
