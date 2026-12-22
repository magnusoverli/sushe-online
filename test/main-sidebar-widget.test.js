const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const { setImmediate: nextTurn } = require('node:timers/promises');
const { setCurrentUser } = require('../src/js/modules/app-state.js');
const { updateUserPreferences } = require('../src/js/modules/state-events.js');

async function mountSidebar(t) {
  const actions = [];
  const win = new globalThis.EventTarget();
  const doc = new globalThis.EventTarget();
  doc.getElementById = () => null;
  doc.body = { classList: new Set() };
  doc.body.classList.contains = doc.body.classList.has;
  globalThis.document = doc;
  globalThis.window = win;
  win.player = {
    stopPlaybackTracking() {
      actions.push('stop');
      win.dispatchEvent(new globalThis.Event('spotify-playback-change'));
    },
    initMiniplayer: () => actions.push('desktop'),
    initPlaybackTracking: () => actions.push('mobile'),
    initTidalWidget: () => actions.push('tidal'),
  };

  // Run the real sidebar bootstrap and scheduler, isolating the rest of the
  // app and both playback providers from the test.
  const main = pathToFileURL(require.resolve('../src/js/main.js')).href;
  const stubs = {
    './app.js': '',
    './modules/my-audio/player.js': 'export function initializeAudio() {}',
    './modules/spotify-player.js':
      'export const { stopPlaybackTracking, initMiniplayer, initPlaybackTracking } = window.player;',
    './modules/tidal-widget.js':
      'export const { initTidalWidget } = window.player;',
  };
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL === main && Object.hasOwn(stubs, specifier)) {
        return {
          url: 'data:text/javascript,' + encodeURIComponent(stubs[specifier]),
          shortCircuit: true,
        };
      }
      return next(specifier, context);
    },
  });
  t.after(() => {
    hooks.deregister();
    delete globalThis.window;
    delete globalThis.document;
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await import(main);
  doc.dispatchEvent(new globalThis.Event('DOMContentLoaded'));
  return { win, actions };
}

test('sidebar honors connected services, viewport and a superseding preference change', async (t) => {
  const { win, actions } = await mountSidebar(t);
  const connected = { spotifyAuth: true, tidalAuth: true };
  setCurrentUser(connected);
  assert.deepEqual(actions, []);
  win.dispatchEvent(new globalThis.Event('pointerdown'));
  await nextTurn();
  assert.deepEqual(actions.splice(0), ['stop', 'desktop']);

  const classes = globalThis.document.body.classList;
  classes.add('with-my-audio');
  win.dispatchEvent(new globalThis.Event('local-playback-start'));
  updateUserPreferences({ musicService: 'tidal' });
  await nextTurn();
  assert.deepEqual(actions, []);
  classes.delete('with-my-audio');
  win.dispatchEvent(new globalThis.Event('local-playback-stop'));
  await nextTurn();
  assert.deepEqual(actions.splice(0), ['stop', 'tidal']);

  for (const [spotifyAuth, tidalAuth, musicService, expected] of [
    [true, true, 'spotify', 'desktop'],
    [true, true, 'tidal', 'tidal'],
    [false, true, 'spotify', 'tidal'],
    [true, false, 'tidal', 'desktop'],
    [true, true, 'qobuz', 'desktop'],
    [false, true, 'qobuz', 'tidal'],
    [false, false, null, 'desktop'],
  ]) {
    updateUserPreferences({ spotifyAuth, tidalAuth, musicService });
    await nextTurn();
    assert.deepEqual(actions.splice(0), ['stop', expected]);
  }

  win.innerWidth = 480;
  updateUserPreferences({ spotifyAuth: true, tidalAuth: true });
  await nextTurn();
  assert.deepEqual(actions.splice(0), ['stop', 'mobile']);

  win.addEventListener(
    'spotify-playback-change',
    () => {
      globalThis.queueMicrotask(() =>
        updateUserPreferences({ musicService: 'tidal' })
      );
    },
    { once: true }
  );
  updateUserPreferences({ musicService: 'spotify' });
  await nextTurn();
  assert.deepEqual(actions, ['stop', 'stop', 'tidal']);
});
