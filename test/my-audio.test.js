const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { zipSync } = require('fflate');
const { validateReview } = require('../services/my-audio/review');
const { inspect } = require('../services/my-audio/media');

test('review accepts partial albums in disc order and rejects ambiguous slots or reused files', () => {
  const items = [{ source: 'a' }, { source: 'b' }];
  const a = {
    index: 0,
    disc: 2,
    position: 3,
    title: 'Third',
    source: 'forged',
  };
  const b = { index: 1, disc: 1, position: 3, title: 'Third' };
  assert.deepEqual(
    validateReview(items, [a, b]).map((t) => t.source),
    ['b', 'a']
  );
  for (const bad of [
    { disc: 1 },
    { index: 1 },
    { index: -1 },
    { title: ' ' },
    { position: 0 },
    { position: 3.5 },
  ]) {
    assert.throws(() => validateReview(items, [{ ...a, ...bad }, b]), {
      audioStatus: 400,
    });
  }
});

test('proposed matches prioritize titles over conflicting numbers and escape metadata', async () => {
  const { matchFiles, renderReview } =
    await import('../src/js/modules/my-audio/review.js');
  const review = {
    artist: 'Artist',
    album: 'Test',
    tracks: [{ name: 'One' }, { name: 'Two' }],
    items: [
      {
        title: 'Two',
        position: 1,
        disc: 1,
        index: 0,
        name: '<input>.mp3',
        duration: 25000,
      },
      {
        title: 'One',
        position: 2,
        disc: 1,
        index: 1,
        name: 'demo.wav',
        duration: 28000,
      },
    ],
  };
  assert.deepEqual(
    matchFiles(review).map((t) => t.index),
    [1, 0]
  );
  assert.doesNotMatch(renderReview(review), /<input>\.mp3|name="publish"/);
  assert.match(renderReview({ ...review, tracks: [] }), /name="publish"/);
});

test('unsafe, empty and invalid archives are rejected before conversion', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'audio-zip-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'input.zip');
  for (const data of [
    zipSync({ '../bad.mp3': new Uint8Array() }),
    zipSync({ 'art.jpg': new Uint8Array() }),
    Buffer.from('invalid'),
  ]) {
    await writeFile(path, data);
    await assert.rejects(inspect([{ originalname: 'input.zip', path }], dir));
  }
});

test('fallback applies to missing albums or tracks on the chosen provider only', async (t) => {
  const { openInMusicApp } =
    await import('../src/js/utils/playback-service.js');
  const fallback = t.mock.fn(() => true);
  const toast = t.mock.fn();
  t.mock.method(console, 'error', () => {});
  const params = { artist: 'Artist', album: 'Title', albumId: 'local' };
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    globalThis.Response.json({ error: 'No match' }, { status: 404 })
  );
  await openInMusicApp(
    'tidal',
    'track',
    { ...params, track: 'B' },
    toast,
    fallback
  );
  assert.deepEqual(fallback.mock.calls[0].arguments, ['local', 'B']);
  assert.match(fetch.mock.calls[0].arguments[0], /^\/api\/tidal\/track\?/);
  await openInMusicApp('spotify', 'album', params, toast, fallback);
  assert.deepEqual(fallback.mock.calls[1].arguments, ['local', undefined]);
  fetch.mock.mockImplementation(async () =>
    globalThis.Response.json({ error: 'Unavailable' }, { status: 503 })
  );
  await openInMusicApp('spotify', 'album', params, toast, fallback);
  assert.equal(fallback.mock.calls.length, 2);
  assert.equal(toast.mock.calls.length, 1);
});
