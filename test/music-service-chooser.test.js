const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setCurrentUser } = require('../src/js/modules/app-state.js');
const { chooseService } = require('../src/js/utils/music-service-chooser.js');

for (const [spotifyAuth, tidalAuth, musicService, expected] of [
  [true, true, 'spotify', 'spotify'],
  [true, true, 'tidal', 'tidal'],
  [true, true, 'qobuz', 'qobuz'],
  [true, false, 'spotify', 'spotify'],
  [false, true, 'tidal', 'tidal'],
  [false, false, 'qobuz', 'qobuz'],
  [true, false, null, 'spotify'],
  [false, true, null, 'tidal'],
  [false, true, 'spotify', 'tidal'],
  [true, false, 'tidal', 'spotify'],
]) {
  test(`chooses ${expected} directly with Spotify=${spotifyAuth}, Tidal=${tidalAuth}, preference=${musicService}`, async () => {
    setCurrentUser({ spotifyAuth, tidalAuth, musicService });
    assert.equal(await chooseService(assert.fail), expected);
  });
}

for (const [spotify, tidal, musicService, selection] of [
  [true, true, null, 'spotify'],
  [true, true, '', null],
  [false, false, null, 'qobuz'],
  [false, false, 'spotify', null],
  [false, false, 'tidal', 'qobuz'],
]) {
  test(`offers available services with Spotify=${spotify}, Tidal=${tidal}, preference=${musicService}`, async (t) => {
    setCurrentUser({ spotifyAuth: spotify, tidalAuth: tidal, musicService });
    const picker = t.mock.fn(async () => selection);
    assert.equal(await chooseService(picker), selection);
    assert.equal(picker.mock.callCount(), 1);
    assert.deepEqual(picker.mock.calls[0].arguments, [
      { spotify, tidal, qobuz: true },
    ]);
  });
}

test('skips the picker when no user is signed in', async () => {
  setCurrentUser(null);
  assert.equal(await chooseService(assert.fail), null);
});
