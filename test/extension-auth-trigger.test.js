const { test } = require('node:test');
const assert = require('node:assert/strict');

const settle = () => new Promise((resolve) => setImmediate(resolve));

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
  await settle();
  assert.equal(starts, 1);
});

test('a click just before the extension signal does not authorize twice', async () => {
  const { setupAuthorization } =
    await import('../src/js/modules/extension-auth-trigger.js');
  const page = fakePage();
  let starts = 0;
  let finish;
  setupAuthorization(
    () => {
      starts++;
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
    page.doc,
    page.win
  );
  page.fire('click');
  await settle();
  page.fire('sushe-auth-pending');
  await settle();
  assert.equal(starts, 1);
  finish();
  await settle();
  // Once finished (e.g. failed), Retry can start again.
  page.fire('click');
  await settle();
  assert.equal(starts, 2);
});

test('the extension login starts once, whether it was flagged before or after load', async () => {
  const { setupAuthorization } =
    await import('../src/js/modules/extension-auth-trigger.js');
  const early = fakePage({ susheExtensionLogin: 'pending' });
  let earlyStarts = 0;
  setupAuthorization(() => earlyStarts++, early.doc, early.win);
  early.fire('sushe-auth-pending');
  await settle();
  assert.equal(earlyStarts, 1);

  const late = fakePage();
  let lateStarts = 0;
  setupAuthorization(() => lateStarts++, late.doc, late.win);
  late.fire('sushe-auth-pending');
  await settle();
  late.fire('sushe-auth-pending');
  await settle();
  assert.equal(lateStarts, 1);
  // Retry after a failure still works through the button.
  late.fire('click');
  await settle();
  assert.equal(lateStarts, 2);
});
