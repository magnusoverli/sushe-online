/**
 * Tests for the app page shell modules that replaced inline view scripts:
 * app-actions, mobile-drawer and app-page-data.
 */
const { describe, it, beforeEach, mock } = require('node:test');
const assert = require('node:assert');

function fakeElement(extra = {}) {
  const classes = new Set(extra.classes || []);
  const listeners = {};
  return {
    dataset: { ...(extra.dataset || {}) },
    style: {},
    offsetWidth: 288,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
    },
    addEventListener: (type, fn) => {
      (listeners[type] ||= []).push(fn);
    },
    removeEventListener: (type, fn) => {
      listeners[type] = (listeners[type] || []).filter((f) => f !== fn);
    },
    fire: (type, event) => (listeners[type] || []).forEach((fn) => fn(event)),
    listenerCount: (type) => (listeners[type] || []).length,
    ...extra.props,
  };
}

describe('app-actions', () => {
  let actions;
  beforeEach(async () => {
    actions = await import('../src/js/modules/app-actions.js');
    actions.resetAppActions();
  });

  it('runs registered actions and ignores unknown ones', () => {
    const handler = mock.fn(() => 'done');
    actions.defineAppAction('open-about', handler);
    assert.strictEqual(actions.runAppAction('open-about', 1), 'done');
    assert.deepStrictEqual(handler.mock.calls[0].arguments, [1]);
    assert.strictEqual(actions.runAppAction('missing'), undefined);
  });

  it('loads panels only on demand, retries a failed import and reuses the panel', async () => {
    const open = mock.fn();
    const onError = mock.fn();
    const load = mock.fn(async () => open);
    load.mock.mockImplementationOnce(async () => {
      throw new Error('offline');
    });
    actions.definePanelAction('open-about', load, onError);
    assert.strictEqual(load.mock.callCount(), 0);
    await actions.runAppAction('open-about');
    assert.strictEqual(onError.mock.callCount(), 1);
    await actions.runAppAction('open-about');
    await actions.runAppAction('open-about');
    assert.strictEqual(load.mock.callCount(), 2);
    assert.strictEqual(open.mock.callCount(), 2);
  });

  it('ignores stale panel loads after a header search and reuses the loaded panel', async () => {
    const doc = fakeElement();
    const uninstall = actions.installAppActionDelegation(doc);
    const open = mock.fn();
    const load = mock.fn(async () => open);
    actions.definePanelAction('open-about', load, assert.fail);
    const pending = actions.runAppAction('open-about');
    doc.fire('click', {
      target: {
        closest: (selector) => (selector.includes('header') ? {} : null),
      },
    });
    await pending;
    assert.strictEqual(open.mock.callCount(), 0);
    await actions.runAppAction('open-about');
    assert.strictEqual(open.mock.callCount(), 1);
    assert.strictEqual(load.mock.callCount(), 1);
    uninstall();
    assert.strictEqual(doc.listenerCount('click'), 0);
  });

  it('routes [data-app-action] clicks and optionally closes the drawer', () => {
    const doc = fakeElement();
    const create = mock.fn();
    const toggle = mock.fn();
    actions.defineAppAction(actions.APP_ACTIONS.CREATE_LIST, create);
    actions.defineAppAction(actions.APP_ACTIONS.TOGGLE_MOBILE_MENU, toggle);
    actions.installAppActionDelegation(doc);

    const button = {
      dataset: { appAction: 'create-list' },
      hasAttribute: (name) => name === 'data-close-mobile-menu',
    };
    const event = {
      target: { closest: () => button },
      preventDefault: mock.fn(),
    };
    doc.fire('click', event);

    assert.strictEqual(create.mock.callCount(), 1);
    assert.strictEqual(toggle.mock.callCount(), 1);
    assert.strictEqual(event.preventDefault.mock.callCount(), 1);
  });

  it('leaves clicks without a known action alone', () => {
    const doc = fakeElement();
    actions.installAppActionDelegation(doc);
    const event = {
      target: { closest: () => ({ dataset: { appAction: 'nope' } }) },
      preventDefault: mock.fn(),
    };
    doc.fire('click', event);
    doc.fire('click', { target: { closest: () => null } });
    assert.strictEqual(event.preventDefault.mock.callCount(), 0);
  });
});

describe('mobile-drawer', () => {
  function setup({ dragActive = false } = {}) {
    const els = {
      mobileMenu: fakeElement({
        classes: ['pointer-events-none'],
        dataset: {},
      }),
      mobileMenuBackdrop: fakeElement(),
      mobileMenuDrawer: fakeElement(),
      addAlbumFAB: fakeElement(),
      albumContainer: fakeElement(),
    };
    const doc = {
      body: { style: {} },
      getElementById: (id) => els[id] || null,
      addEventListener: mock.fn(),
      removeEventListener: mock.fn(),
    };
    els.mobileMenuDrawer.ownerDocument = doc;
    const timers = [];
    const collapse = mock.fn();
    return {
      els,
      doc,
      timers,
      collapse,
      importDrawer: async () => {
        const { createMobileDrawer } =
          await import('../src/js/modules/mobile-drawer.js');
        return createMobileDrawer({
          doc,
          collapseGroupsForActiveList: collapse,
          isSidebarDragActive: () => dragActive,
          setTimeoutFn: (fn) => timers.push(fn),
        });
      },
    };
  }

  it('opens: shows the drawer, locks scrolling and hides the FAB', async () => {
    const t = setup();
    const drawer = await t.importDrawer();
    drawer.toggle();

    assert.strictEqual(t.els.mobileMenu.dataset.open, 'true');
    assert.strictEqual(t.els.mobileMenu.style.visibility, 'visible');
    assert.strictEqual(
      t.els.mobileMenu.classList.contains('pointer-events-none'),
      false
    );
    assert.strictEqual(t.els.mobileMenuDrawer.style.transform, 'translateX(0)');
    assert.strictEqual(t.doc.body.style.overflow, 'hidden');
    assert.strictEqual(t.els.addAlbumFAB.style.opacity, '0');
    assert.strictEqual(t.collapse.mock.callCount(), 1);
    assert.strictEqual(t.els.mobileMenuBackdrop.listenerCount('touchmove'), 1);
  });

  it('closes and hides the menu after the transition', async () => {
    const t = setup();
    const drawer = await t.importDrawer();
    drawer.toggle();
    drawer.toggle();

    assert.strictEqual(t.els.mobileMenu.dataset.open, 'false');
    assert.strictEqual(
      t.els.mobileMenuDrawer.style.transform,
      'translateX(-100%)'
    );
    assert.strictEqual(t.doc.body.style.overflow, '');
    assert.strictEqual(t.els.addAlbumFAB.style.opacity, '');
    assert.strictEqual(t.els.mobileMenuBackdrop.listenerCount('touchmove'), 0);

    t.timers.forEach((fn) => fn());
    assert.strictEqual(t.els.mobileMenu.style.visibility, 'hidden');
    assert.ok(t.els.mobileMenu.classList.contains('pointer-events-none'));
  });

  it('closes on a long enough left swipe, snaps back otherwise', async () => {
    const t = setup();
    const drawer = await t.importDrawer();
    drawer.initializeSwipeToClose();
    drawer.toggle();
    const swipe = (fromX, toX) => {
      t.els.mobileMenuDrawer.fire('touchstart', {
        touches: [{ clientX: fromX }],
      });
      t.els.mobileMenuDrawer.fire('touchmove', { touches: [{ clientX: toX }] });
      t.els.mobileMenuDrawer.fire('touchend', {});
    };

    swipe(200, 150); // 50px: below threshold
    assert.strictEqual(t.els.mobileMenu.dataset.open, 'true');
    assert.strictEqual(t.els.mobileMenuDrawer.style.transform, 'translateX(0)');

    swipe(250, 100); // 150px: closes
    assert.strictEqual(t.els.mobileMenu.dataset.open, 'false');
  });

  it('ignores swipes while a sidebar drag is active', async () => {
    const t = setup({ dragActive: true });
    const drawer = await t.importDrawer();
    drawer.initializeSwipeToClose();
    drawer.toggle();
    t.els.mobileMenuDrawer.fire('touchstart', { touches: [{ clientX: 250 }] });
    t.els.mobileMenuDrawer.fire('touchmove', { touches: [{ clientX: 50 }] });
    t.els.mobileMenuDrawer.fire('touchend', {});
    assert.strictEqual(t.els.mobileMenu.dataset.open, 'true');
  });
});

describe('app-page-data', () => {
  it('loads page data into app state and the CSRF store', async () => {
    const { applyAppPageData } =
      await import('../src/js/modules/app-page-data.js');
    const state = await import('../src/js/modules/app-state.js');
    const csrf = await import('../src/js/modules/csrf-headers.js');

    applyAppPageData({
      currentUser: { username: 'u' },
      lastSelectedList: 'list-1',
      csrfToken: 'tok',
    });
    assert.deepStrictEqual(state.getCurrentUser(), { username: 'u' });
    assert.strictEqual(state.getLastSelectedList(), 'list-1');
    assert.strictEqual(csrf.getCsrfToken(), 'tok');
    assert.deepStrictEqual(csrf.csrfHeaders(), { 'X-CSRF-Token': 'tok' });

    applyAppPageData({});
    assert.strictEqual(state.getCurrentUser(), null);
    assert.strictEqual(state.getLastSelectedList(), null);
    assert.strictEqual(csrf.getCsrfToken(), '');
    assert.deepStrictEqual(csrf.csrfHeaders(), {});
  });

  it('patches the current user in place', async () => {
    const state = await import('../src/js/modules/app-state.js');
    const user = { username: 'u', musicService: null };
    state.setCurrentUser(user);
    state.updateCurrentUser({ musicService: 'tidal' });
    assert.strictEqual(state.getCurrentUser(), user);
    assert.strictEqual(user.musicService, 'tidal');
    state.setCurrentUser(null);
    assert.doesNotThrow(() => state.updateCurrentUser({ a: 1 }));
  });
});
