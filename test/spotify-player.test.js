const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setImmediate: nextTurn } = require('node:timers/promises');
const { setCurrentUser } = require('../src/js/modules/app-state.js');

function control() {
  const classes = new Set();
  return Object.assign(new globalThis.EventTarget(), {
    classList: {
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
      contains: (name) => classes.has(name),
    },
    style: { setProperty() {} },
  });
}

async function mountPlayer(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const player = await import('../src/js/modules/spotify-player.js');
  const elements = {
    spotifyMiniplayer: control(),
    miniplayerProgress: control(),
    miniplayerVolume: control(),
    miniplayerPrev: control(),
    miniplayerNext: control(),
    toast: control(),
  };
  const doc = new globalThis.EventTarget();
  doc.getElementById = (id) => elements[id] ?? null;
  doc.querySelector = () => null;
  globalThis.document = doc;
  globalThis.window = new globalThis.EventTarget();
  setCurrentUser({ spotifyAuth: true });
  t.after(() => {
    player.stopPlaybackTracking();
    setCurrentUser(null);
    delete globalThis.document;
    delete globalThis.window;
  });

  const requests = [];
  const playback = {
    device: { name: 'Test', volume_percent: 60 },
    item: { id: 'song', name: 'Song', duration_ms: 60000 },
    progress_ms: 30000,
    is_playing: false,
  };
  let fail = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === '/api/spotify/playback') {
      requests.push(['poll', elements.miniplayerProgress.value]);
      return globalThis.Response.json(playback);
    }
    requests.push([options.method, url]);
    return fail
      ? globalThis.Response.json({ code: 'PREMIUM_REQUIRED' }, { status: 403 })
      : globalThis.Response.json({});
  });
  player.initMiniplayer();
  await nextTurn();
  assert.equal(elements.miniplayerProgress.value, 500);
  requests.length = 0;
  return { doc, elements, requests, failSkips: () => (fail = true) };
}

test('desktop player controls keep skip direction, progress and volume in sync', async (t) => {
  const { doc, elements, requests, failSkips } = await mountPlayer(t);
  for (const [button, direction, code] of [
    [elements.miniplayerNext, 'next', 'ArrowRight'],
    [elements.miniplayerPrev, 'previous', 'ArrowLeft'],
  ]) {
    const skip = ['POST', '/api/spotify/' + direction];
    const shortcut = () => {
      const event = new globalThis.Event('keydown', { cancelable: true });
      Object.assign(event, { shiftKey: true, code });
      doc.dispatchEvent(event);
      assert.ok(event.defaultPrevented);
    };

    button.dispatchEvent(new globalThis.Event('click'));
    assert.ok(button.classList.contains('pointer-events-none'));
    shortcut();
    await nextTurn();
    assert.deepEqual(
      requests.filter(([type]) => type === 'POST'),
      [skip]
    );
    assert.deepEqual(requests[1], ['poll', 0]);
    assert.ok(!button.classList.contains('pointer-events-none'));
    requests.length = 0;

    shortcut();
    await nextTurn();
    assert.deepEqual(requests[0], skip);
    assert.deepEqual(requests[1], ['poll', 0]);
    requests.length = 0;
  }

  const volume = elements.miniplayerVolume;
  for (const end of ['pointerup', 'pointercancel']) {
    volume.dispatchEvent(new globalThis.Event('pointerdown'));
    volume.value = 15;
    t.mock.timers.tick(5000);
    await nextTurn();
    assert.equal(volume.value, 15);
    doc.dispatchEvent(new globalThis.Event(end));
    t.mock.timers.tick(5000);
    await nextTurn();
    assert.equal(volume.value, 60);
  }

  requests.length = 0;
  failSkips();
  elements.miniplayerPrev.dispatchEvent(new globalThis.Event('click'));
  await nextTurn();
  assert.deepEqual(requests, [['POST', '/api/spotify/previous']]);
  assert.equal(elements.miniplayerProgress.value, 500);
  assert.equal(elements.toast.textContent, 'Failed to skip track');
  assert.ok(!elements.miniplayerPrev.classList.contains('pointer-events-none'));
});
