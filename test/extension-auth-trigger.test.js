const { test } = require('node:test');
const assert = require('node:assert/strict');

function fakePage(dataset = {}) {
  const listeners = {};
  const target = () => ({
    addEventListener: (type, listener) => {
      (listeners[type] ||= []).push(listener);
    },
  });
  const button = target();
  const win = target();
  const fire = (type) => (listeners[type] || []).forEach((fn) => fn());
  return {
    doc: {
      documentElement: { dataset },
      getElementById: (id) => (id === 'authorizeBtn' ? button : null),
    },
    win,
    fire,
  };
}

test('authorization waits for a click when the extension did not open the tab', async () => {
  const { setupAuthorization } =
    await import('../src/js/modules/extension-auth-trigger.js');
  const page = fakePage();
  let starts = 0;
  setupAuthorization(() => starts++, page.doc, page.win);
  assert.equal(starts, 0);
  page.fire('click');
  assert.equal(starts, 1);
});

test('the extension login starts once, whether it was flagged before or after load', async () => {
  const { setupAuthorization } =
    await import('../src/js/modules/extension-auth-trigger.js');
  const early = fakePage({ susheExtensionLogin: 'pending' });
  let earlyStarts = 0;
  setupAuthorization(() => earlyStarts++, early.doc, early.win);
  early.fire('sushe-auth-pending');
  assert.equal(earlyStarts, 1);

  const late = fakePage();
  let lateStarts = 0;
  setupAuthorization(() => lateStarts++, late.doc, late.win);
  late.fire('sushe-auth-pending');
  late.fire('sushe-auth-pending');
  assert.equal(lateStarts, 1);
  // Retry after a failure still works through the button.
  late.fire('click');
  assert.equal(lateStarts, 2);
});
