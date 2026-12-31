const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { randomBytes, randomUUID } = require('node:crypto');
const path = require('node:path');
const { tmpdir } = require('node:os');
const express = require('express');
const request = require('supertest');
const register = require('../routes/admin/audio-backup');
const { ensureAdmin } = require('../middleware/auth');
const { CHUNK_BYTES } = require('../services/my-audio/chunks');

const { until } = require('../services/recovery/worker');
const url = '/admin/audio-backup';
const binary = 'application/octet-stream';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(tmpdir(), 'audio-backup-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const records = [];
  const key = randomBytes(32);
  const app = express();
  const repo = {
    inventory: async () =>
      records.map(({ id, user_id, bytes }) => ({ id, user_id, bytes })),
    backupKey: async () => key,
    owns: async (owner, id) =>
      records.some((t) => t.user_id === owner && t.id === id),
  };
  register(app, {
    root,
    repo,
    logger: { info() {}, error() {}, warn() {} },
    ensureAdmin,
    ensureAuthAPI(req, res, next) {
      req.user = {
        _id: req.get('actor') || 'admin',
        role: req.get('role') || 'admin',
      };
      next();
    },
  });
  const api = request(app);
  async function add(size = 100) {
    const id = randomUUID();
    const record = {
      id,
      user_id: randomUUID(),
      data: randomBytes(size),
      bytes: size,
      file: path.join(root, id + '.m4a'),
    };
    await fs.writeFile(record.file, record.data);
    records.push(record);
    return record;
  }
  const start = (mode, archive) => {
    const req = api.post(url + '/' + mode).type(binary);
    if (!archive) return req;
    return req
      .query({ size: archive.length })
      .send(archive.subarray(0, archive.readUInt32BE(8)));
  };
  async function waitForDownload(id) {
    await until(
      async () => {
        const { body } = await api
          .get(url + '/' + id + '/progress')
          .expect(200);
        if (!body.finished) return false;
        assert.equal(body.complete, true);
        return true;
      },
      undefined,
      5000
    );
  }
  async function download(previous) {
    const { body: job } = await start('download', previous).expect(200);
    const { body } = await api
      .get(url + '/' + job.id + '/download')
      .expect('Cache-Control', /no-store/)
      .expect(200);
    assert.equal(body.length, job.total);
    await waitForDownload(job.id);
    return body;
  }
  const send = (id, next, archive) =>
    api
      .put(url + '/' + id + '/blocks/' + next.offset)
      .type(binary)
      .send(archive.subarray(next.offset, next.offset + next.length));
  const cancel = (id) => api.delete(url + '/' + id).expect(204);
  async function restore(archive) {
    const { body: job } = await start('restore', archive).expect(200);
    let state = job;
    while (state.next) {
      const response = await send(job.id, state.next, archive).expect(200);
      const retry = await send(job.id, state.next, archive).expect(200);
      assert.deepEqual(retry.body, response.body);
      state = response.body;
    }
    await cancel(job.id);
    return state.restored;
  }
  return {
    root,
    api,
    records,
    add,
    start,
    waitForDownload,
    download,
    restore,
    send,
    cancel,
    key,
  };
}

test('audio archives are private, admin-only, exclusive and bound to the initiating admin', async (t) => {
  const { api, start, add, cancel, waitForDownload } = await fixture(t);
  const record = await add();
  await api
    .get(url + '/integrity')
    .set('role', 'user')
    .expect(403);
  await start('download').set('role', 'user').expect(403);
  const { body: job } = await start('download').expect(200);
  await start('download').expect(409);
  const base = url + '/' + job.id;
  await api
    .get(base + '/download')
    .set('actor', 'other')
    .expect(404);
  await api.delete(base).set('actor', 'other').expect(404);
  const { body } = await api.get(base + '/download').expect(200);
  await waitForDownload(job.id);
  assert.ok(!body.includes(record.data));
  assert.ok(!body.includes(record.id));
  assert.ok(!body.includes(record.user_id));
  await api.get(base + '/download').expect(404);
  const { body: empty } = await start('restore', body).expect(200);
  assert.equal(empty.next, null);
  await cancel(empty.id);
});

test('incremental snapshots can be applied independently, in any order, to older or newer inventories', async (t) => {
  const { add, records, download, restore, start } = await fixture(t);
  const a = await add(30000);
  const full = await download();
  await start('download', full).expect(409);
  const b = await add();
  const increment = await download(full);
  const c = await add();
  const next = await download(increment);
  assert.ok(increment.length < full.length && next.length < full.length);
  await Promise.all(records.map((r) => fs.unlink(r.file)));
  records.pop();
  assert.equal(await restore(next), 0);
  assert.equal(await restore(increment), 1);
  assert.equal(await restore(full), 1);
  records.push(c);
  assert.equal(await restore(next), 1);
  assert.equal(await restore(increment), 0);
  for (const r of [a, b, c])
    assert.deepEqual(await fs.readFile(r.file), r.data);
});

test('tampering, a different key, truncation or a different owner cannot publish a recording', async (t) => {
  const { key, root, add, download, start, send } = await fixture(t);
  const record = await add();
  const archive = await download();
  await fs.unlink(record.file);
  await start('restore', archive.subarray(0, -1)).expect(400);
  key[1] ^= 1;
  await start('restore', archive).expect(400);
  key[1] ^= 1;
  archive[40] ^= 1;
  await start('restore', archive).expect(400);
  archive[40] ^= 1;
  record.user_id = randomUUID();
  const { body: job } = await start('restore', archive).expect(200);
  await send(job.id, job.next, archive).expect(400);
  assert.deepEqual(await fs.readdir(root), []);
});

test('an interrupted or damaged multi-block restore leaves no partial live file and can be retried', async (t) => {
  const { root, add, download, start, send, cancel, restore } =
    await fixture(t);
  const record = await add(CHUNK_BYTES + 512);
  const archive = await download();
  await fs.unlink(record.file);
  for (const interrupt of [true, false]) {
    const { body: job } = await start('restore', archive).expect(200);
    assert.equal(job.next.length, CHUNK_BYTES);
    const { body: mid } = await send(job.id, job.next, archive).expect(200);
    await assert.rejects(fs.stat(record.file), { code: 'ENOENT' });
    if (interrupt) await cancel(job.id);
    else {
      archive[archive.length - 1] ^= 1;
      await send(job.id, mid.next, archive).expect(400);
      archive[archive.length - 1] ^= 1;
    }
    assert.deepEqual(await fs.readdir(root), []);
  }
  assert.equal(await restore(archive), 1);
  assert.ok(record.data.equals(await fs.readFile(record.file)));
});

test('integrity counts unsafe, missing and orphaned files without exposing contents or overwriting anything', async (t) => {
  const { root, api, records, add, start, download, send, cancel } =
    await fixture(t);
  const a = await add();
  const b = await add();
  const c = await add();
  const d = await add();
  const full = await download();
  records.pop();
  await fs.unlink(a.file);
  await fs.unlink(b.file);
  await fs.symlink(d.file, b.file);
  await fs.truncate(c.file, 1);
  await fs.mkdir(path.join(root, 'upload-abc123'));
  const info = await api.get(url + '/integrity').expect(200);
  assert.deepEqual(info.body, { total: 3, missing: 1, invalid: 2, orphans: 1 });
  await start('download').expect(409);
  const { body: job } = await start('restore', full).expect(200);
  await fs.writeFile(a.file, 'concurrent write');
  const { body: result } = await send(job.id, job.next, full).expect(200);
  assert.equal(result.restored, 0);
  assert.equal(result.next, null);
  await cancel(job.id);
  assert.equal(await fs.readFile(a.file, 'utf8'), 'concurrent write');
  assert.deepEqual(await fs.readFile(d.file), d.data);
});
