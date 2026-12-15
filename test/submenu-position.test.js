const { describe, it } = require('node:test');
const assert = require('node:assert');

describe('submenu position', () => {
  let mod;
  it('loads', async () => {
    mod = await import('../src/js/utils/submenu-position.js');
  });

  it('opens on the right when there is room', () => {
    assert.strictEqual(
      mod.computeSubmenuLeft({ left: 100, right: 300 }, 200, 1000),
      300
    );
  });

  it('opens on the left when the right side lacks room', () => {
    assert.strictEqual(
      mod.computeSubmenuLeft({ left: 1590, right: 1785 }, 180, 1813),
      1410
    );
  });

  it('picks the side that cuts off less when neither fits', () => {
    assert.strictEqual(
      mod.computeSubmenuLeft({ left: 50, right: 250 }, 300, 400),
      250
    );
    assert.strictEqual(
      mod.computeSubmenuLeft({ left: 20, right: 220 }, 300, 600),
      220
    );
  });

  it('keeps a nested submenu on the side its parent flipped to', () => {
    // Year submenu flipped left of the root menu (1410-1590); the lists
    // submenu must not open back over the root menu at 1590.
    const yearRect = { left: 1410, right: 1590 };
    assert.strictEqual(mod.computeSubmenuLeft(yearRect, 180, 1813), 1590);
    assert.strictEqual(
      mod.computeSubmenuLeft(yearRect, 180, 1813, { preferLeft: true }),
      1230
    );
    // No room on the left either: fall back to the usual rule.
    assert.strictEqual(
      mod.computeSubmenuLeft({ left: 100, right: 280 }, 180, 1813, {
        preferLeft: true,
      }),
      280
    );
  });

  it('keeps the submenu inside the viewport vertically', () => {
    assert.strictEqual(mod.computeSubmenuTop(100, 200, 900), 100);
    assert.strictEqual(mod.computeSubmenuTop(800, 200, 900), 692);
    assert.strictEqual(mod.computeSubmenuTop(-5, 200, 900), 8);
  });

  it('places a hidden submenu without showing it', () => {
    const classes = new Set(['hidden']);
    const submenu = {
      style: {},
      dataset: {},
      classList: {
        contains: (c) => classes.has(c),
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
      },
      getBoundingClientRect: () =>
        classes.has('hidden')
          ? { width: 0, height: 0 }
          : { width: 180, height: 120 },
    };
    mod.placeSubmenu(submenu, { left: 1590, right: 1785 }, 230, {
      innerWidth: 1813,
      innerHeight: 900,
    });
    assert.strictEqual(submenu.style.left, '1410px');
    assert.strictEqual(submenu.style.top, '230px');
    assert.ok(classes.has('hidden'));
    assert.strictEqual(submenu.dataset.submenuSide, 'left');

    mod.placeSubmenu(
      submenu,
      { left: 1410, right: 1590 },
      230,
      { innerWidth: 1813, innerHeight: 900 },
      { parentSide: 'left' }
    );
    assert.strictEqual(submenu.style.left, '1230px');
  });
});
