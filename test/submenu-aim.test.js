const { describe, it, mock } = require('node:test');
const assert = require('node:assert/strict');

describe('diagonal submenu navigation', async () => {
  const { aimsAtSubmenu, createSubmenuAim, SUBMENU_GRACE_MS } =
    await import('../src/js/utils/submenu-aim.js');
  const point = (clientX, clientY) => ({
    type: 'mouseenter',
    clientX,
    clientY,
  });
  const panel = {
    classList: { contains: () => false },
    getBoundingClientRect: () => ({
      left: 100,
      right: 200,
      top: 20,
      bottom: 140,
    }),
  };
  it('accepts diagonals towards either edge and rejects vertical travel, misses and movement away', () => {
    assert.equal(aimsAtSubmenu(point(10, 10), point(60, 45), panel), true);
    assert.equal(aimsAtSubmenu(point(290, 10), point(240, 45), panel), true);
    assert.equal(aimsAtSubmenu(point(10, 10), point(10, 45), panel), false);
    assert.equal(aimsAtSubmenu(point(10, 10), point(11, 45), panel), false);
    assert.equal(aimsAtSubmenu(point(60, 10), point(10, 45), panel), false);
  });

  it('switches after the grace period only if the pointer stays on the new row', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let remember;
    const aim = createSubmenuAim({
      addEventListener: (_, handler) => {
        remember = handler;
      },
      removeEventListener() {},
    });
    const show = mock.fn();
    remember(point(10, 10));
    aim.enter(point(60, 45), panel, show);
    t.mock.timers.tick(SUBMENU_GRACE_MS - 1);
    assert.equal(show.mock.callCount(), 0);
    t.mock.timers.tick(1);
    assert.equal(show.mock.callCount(), 1);
    aim.enter(point(60, 45), panel, show);
    aim.cancel();
    t.mock.timers.tick(SUBMENU_GRACE_MS);
    assert.equal(show.mock.callCount(), 1);
    aim.enter(point(10, 45), panel, show);
    assert.equal(show.mock.callCount(), 2);
    aim.destroy();
  });
});
