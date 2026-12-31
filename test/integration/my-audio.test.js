const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { mkdtemp, readdir, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { Pool } = require('pg');
const express = require('express');
const request = require('supertest');
const { PgDatastore } = require('../../db/postgres');
const { createAudioRepository } = require('../../db/repositories/my-audio');
const { convert } = require('../../services/my-audio/media');
const { createAudioBackup } = require('../../services/my-audio/backup');
const register = require('../../routes/api/my-audio');

test('private uploads isolate users while confirmed metadata fills only empty tracklists', async (t) => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = new PgDatastore(pool);
  const repo = createAudioRepository(db);
  const root = await mkdtemp(join(tmpdir(), 'my-audio-'));
  const [owner, other, albumId] = [randomUUID(), randomUUID(), randomUUID()];
  const app = express();
  app.use(express.json());
  const ensureAuthAPI = (req, res, next) => {
    req.user = { _id: req.get('fixture') || owner };
    next();
  };
  const logger = { warn() {} };
  let beforeSave;
  const audio = register(app, {
    app,
    db,
    root,
    ensureAuthAPI,
    logger,
    async convert(source, dest, onProgress) {
      const result = await convert(source, dest, onProgress);
      beforeSave = (await request(app).get('/api/my-audio')).body.job.conversion
        .tracks[0];
      return result;
    },
  });
  t.after(async () => {
    clearInterval(audio);
    await pool.query('DELETE FROM users WHERE _id=ANY($1)', [[owner, other]]);
    await pool.query('DELETE FROM albums WHERE album_id=$1', [albumId]);
    await pool.end();
    await rm(root, { recursive: true, force: true });
  });
  for (const id of [owner, other])
    await pool.query(
      "INSERT INTO users (_id,email,username,hash,role,approval_status) VALUES ($1,$2,$1,'unused','user','approved')",
      [id, id + '@audio.test']
    );
  await pool.query(
    "INSERT INTO albums(album_id,artist,album) VALUES ($1,'An artist','An album')",
    [albumId]
  );

  const api = request(app);
  const base = '/api/my-audio';
  const path = join(root, 'source.flac');
  await promisify(execFile)('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=duration=1',
    '-metadata',
    'title=Embedded',
    '-metadata',
    'track=2/8',
    path,
  ]);
  const stage = () =>
    api
      .post(base + '/uploads')
      .query({ albumId })
      .attach('files', path);
  const preview = (await stage().expect(200)).body;
  assert.equal(preview.items[0].title, 'Embedded');
  assert.equal(preview.items[0].position, 2);
  assert.equal(preview.items[0].source, undefined);
  const url = base + '/uploads/' + preview.id;
  const body = {
    publish: true,
    rows: [{ index: 0, title: 'Confirmed', disc: 1, position: 1 }],
  };
  await api.post(url).set('fixture', other).send(body).expect(404);
  await api.post(url).send(body).expect(202);
  const shared = (await repo.album(albumId)).tracks;
  assert.deepEqual(shared, [
    { name: 'Confirmed', length: 1000, disc: 1, number: 1 },
  ]);
  assert.equal(await repo.contribute(albumId, []), false);
  const first = await finished();
  assert.equal(beforeSave.status, 'converting');
  assert.ok(beforeSave.percent > 0 && beforeSave.percent < 100);
  assert.equal(beforeSave.source, undefined);
  assert.equal((await api.get(base).set('fixture', other)).body.job, undefined);
  const trackUrl = base + '/tracks/' + first.id;
  await api.get(trackUrl).set('fixture', other).expect(404);
  await api.delete(trackUrl).set('fixture', other).expect(404);
  assert.deepEqual((await api.get(base).set('fixture', other)).body.tracks, []);
  await api
    .put(base + '/settings')
    .send({ quota: 0 })
    .expect(403);
  await api
    .get(trackUrl)
    .expect('Content-Type', /audio\/mp4/)
    .expect('Cache-Control', /no-store/)
    .expect(200);
  await roundTripRecording(repo, root, first.id);
  await api.get(trackUrl).expect(200);
  await api.get(trackUrl).set('fixture', other).expect(404);
  const second = (await stage()).body;
  await api
    .post(base + '/uploads/' + second.id)
    .send(body)
    .expect(409);
  await api
    .post(base + '/uploads/' + second.id)
    .send({ ...body, publish: false })
    .expect(202);
  const replacement = await finished();
  const large = { ...replacement, bytes: 2147483647, duration: 1000 };
  assert.notEqual(replacement.id, first.id);
  await api.get(trackUrl).expect(404);
  assert.deepEqual((await repo.album(albumId)).tracks, shared);
  for (const position of [2, 3, 4])
    assert.equal(
      await repo.save(owner, albumId, { ...large, id: randomUUID(), position }),
      position < 4
    );
  await pool.query('DELETE FROM users WHERE _id=$1', [owner]);
  assert.deepEqual(await repo.library(owner), []);
  await repo.cleanup((id) => rm(join(root, id + '.m4a'), { force: true }));
  assert.deepEqual(await readdir(root), ['source.flac']);

  async function finished() {
    for (let n = 0; n < 100; n++) {
      const { job, tracks } = (await api.get(base)).body;
      if (job.status === 'done') {
        assert.deepEqual(job.errors, []);
        assert.deepEqual(job.conversion.tracks, [
          {
            disc: 1,
            position: 1,
            title: 'Confirmed',
            duration: 1000,
            status: 'ready',
            percent: 100,
          },
        ]);
        assert.equal(job.conversion.albumId, albumId);
        assert.equal(tracks.length, 1);
        return tracks[0];
      }
      await wait(50);
    }
    assert.fail('Conversion did not finish');
  }
});

async function roundTripRecording(repo, root, id) {
  const options = {
    root,
    logger: { info() {}, warn() {} },
    repo: {
      ...repo,
      inventory: async () =>
        (await repo.inventory()).filter((track) => track.id === id),
    },
  };
  const backup = createAudioBackup(options);
  const job = await backup.prepare('admin', 'download');
  const pieces = [];
  await backup.download('admin', job.id, async (_, stream) => {
    for await (const block of stream) pieces.push(block);
  });
  const file = join(root, id + '.m4a');
  const before = await readFile(file);
  await rm(file);
  const restarted = createAudioBackup(options);
  const restore = await restarted.prepare(
    'admin',
    'restore',
    pieces[0],
    job.total
  );
  const result = await restarted.append(
    'admin',
    restore.id,
    restore.next.offset,
    pieces[1]
  );
  await restarted.cancel('admin', restore.id);
  assert.equal(result.restored, 1);
  assert.deepEqual(await readFile(file), before);
}
