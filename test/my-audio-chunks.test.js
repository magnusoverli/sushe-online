const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readdir, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const express = require('express');
const request = require('supertest');
const register = require('../routes/api/my-audio');
const { createAudioUploads } = require('../services/my-audio/uploads');
const { CHUNK_BYTES } = require('../services/my-audio/chunks');
const { MAX_BYTES, MAX_TRACKS } = require('../services/my-audio/media');

const repo = {
  async album() {
    return { artist: 'Artist', album: 'Record', tracks: [] };
  },
  async settings() {
    return { quota_mb: 100 };
  },
  async library() {
    return [];
  },
  async cleanup() {},
};
const base = '/api/my-audio';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'audio-chunks-'));
  const app = express();
  app.use(express.json());
  const maintenance = register(app, {
    root,
    repo,
    logger: { warn() {} },
    ensureAuthAPI(req, res, next) {
      req.user = { _id: req.get('fixture') || 'owner' };
      next();
    },
  });
  t.after(async () => {
    clearInterval(maintenance);
    await rm(root, { recursive: true, force: true });
  });
  const api = request(app);
  const start = (files) =>
    api.post(base + '/uploads?albumId=album').send({ files });
  const chunk = (url, index, data) =>
    api
      .put(url + '/chunks/' + index)
      .type('application/octet-stream')
      .send(data);
  return { root, api, start, chunk };
}

test('audio upload validates the whole selection and never trusts file paths', async (t) => {
  const { root, start } = await fixture(t);
  const file = { name: '01.flac', size: 10 };
  for (const files of [
    [],
    [null],
    Array(MAX_TRACKS + 1).fill(file),
    ...['../a.zip', 'dir\\file.mp3', 'bad.exe', 'a\0.flac'].map((name) => [
      { ...file, name },
    ]),
    ...[0, -1, 1.5, '100'].map((size) => [{ ...file, size }]),
  ])
    await start(files).expect(400);
  await start([file, { ...file, size: MAX_BYTES }]).expect(413);
  assert.deepEqual(await readdir(root), []);
});

test('chunks are private, ordered and idempotent across file boundaries', async (t) => {
  const { root, api, start, chunk } = await fixture(t);
  const files = [
    { name: 'one.flac', size: CHUNK_BYTES + 2 },
    { name: 'two.mp3', size: 3 },
  ];
  const { body } = await start(files).expect(200);
  assert.equal(body.chunkSize, 8 * 1024 * 1024);
  const url = base + '/uploads/' + body.id;
  await start(files).expect(409);
  const last = Buffer.from('end');
  const part = Buffer.alloc(CHUNK_BYTES, 1);
  await chunk(url, 0, part).set('fixture', 'other').expect(404);
  await api
    .post(url + '/finish')
    .set('fixture', 'other')
    .expect(404);
  await api.delete(url).set('fixture', 'other').expect(404);
  await chunk(url, 1, last).expect(409);
  await chunk(url, 0, last).expect(400);
  await chunk(url, 0, Buffer.alloc(CHUNK_BYTES + 1)).expect(413);
  await chunk(url, 0, part).expect(204);
  await chunk(url, 0, part).expect(204);
  await chunk(url, 1, Buffer.from('ok')).expect(204);
  await api.post(url + '/finish').expect(409);
  await chunk(url, 2, last).expect(204);
  const { job } = (await api.get(base)).body;
  assert.equal(job.completed, CHUNK_BYTES + 5);
  assert.equal(job.total, job.completed);
  assert.equal(
    (await api.get(base).set('fixture', 'other')).body.job,
    undefined
  );
  const dir = join(root, (await readdir(root))[0]);
  const stored = await Promise.all(
    (await readdir(dir)).map((name) => readFile(join(dir, name)))
  );
  stored.sort((a, b) => a.length - b.length);
  assert.deepEqual(stored, [last, Buffer.concat([part, Buffer.from('ok')])]);
  await api.delete(url).expect(204);
  await chunk(url, 2, last).expect(404);
  assert.deepEqual(await readdir(root), []);
});

async function activeUpload(t) {
  const { root } = await fixture(t);
  const jobs = new Map();
  const uploads = createAudioUploads({
    jobs,
    root,
    repo,
    expiryMs: 1000,
    warn: assert.fail,
  });

  const { id } = await uploads.begin(
    'owner',
    'album',
    [{ name: '01.wav', size: 2 }],
    new AbortController().signal
  );
  return { root, jobs, uploads, id };
}

test('interrupted and concurrent chunk requests cannot advance the offset', async (t) => {
  const { uploads, id, jobs } = await activeUpload(t);
  const pending = Promise.withResolvers();
  const first = uploads.append('owner', id, 0, () => pending.promise);
  const receive = t.mock.fn(() => Buffer.from('xx'));
  await assert.rejects(uploads.append('owner', id, 0, receive), {
    audioStatus: 503,
  });
  assert.equal(receive.mock.callCount(), 0);
  pending.reject(new Error('Disconnected'));
  await assert.rejects(first, /Disconnected/);
  assert.equal(jobs.get('owner').transfer.received, 0);
  await uploads.append('owner', id, 0, receive);
  assert.equal(jobs.get('owner').transfer.received, 2);
  await uploads.cancel('owner', id);
});

test('idle uploads expire and delete their partial files', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { root, jobs, uploads, id } = await activeUpload(t);
  t.mock.timers.tick(750);
  await uploads.append('owner', id, 0, () => Buffer.from('xx'));
  t.mock.timers.tick(750);
  assert.ok(jobs.has('owner'));
  t.mock.timers.tick(251);
  assert.equal(jobs.has('owner'), false);
  await t.waitFor(async () => (await readdir(root)).length === 0);
});
