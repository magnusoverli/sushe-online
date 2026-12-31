const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');
const { createAudioBackup } = require('../services/my-audio/backup');

async function fixture(t) {
  const root = await fs.mkdtemp(join(tmpdir(), 'audio-transfer-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const key = randomBytes(32);
  const bytes = Buffer.alloc(128, 42);
  const id = randomUUID();
  const file = join(root, id + '.m4a');
  await fs.writeFile(file, bytes);
  const repo = {
    inventory: async () => [{ id, user_id: 'listener', bytes: bytes.length }],
    backupKey: async () => key,
    owns: async () => true,
  };
  const logger = { info() {}, warn() {} };
  const service = createAudioBackup({ root, repo, logger });
  return { service, repo, bytes, file };
}

for (const scenario of ['cancel', 'poll failure']) {
  test(
    'an unclaimed download releases the transfer slot on ' + scenario,
    async (t) => {
      const { downloadAudio } =
        await import('../src/js/modules/settings-drawer/handlers/audio-transfer.js');
      const { service } = await fixture(t);
      const controller = new AbortController();
      const failure = new Error('Progress unavailable');
      const apiCall = async (path, { method, signal }) => {
        signal.throwIfAborted();
        if (method === 'POST') return service.prepare('admin', 'download');
        if (method === 'DELETE')
          return service.cancel('admin', path.split('/').pop());
        throw failure;
      };
      // A blocked browser download never reaches the service's streaming handler.
      const doc = {
        body: { appendChild() {} },
        createElement: () => ({
          click() {
            if (scenario === 'cancel')
              globalThis.queueMicrotask(() => controller.abort());
          },
          remove() {},
        }),
      };
      const progress = { waiting() {} };
      const attempt = downloadAudio({
        apiCall,
        doc,
        signal: controller.signal,
        progress,
      });
      if (scenario === 'cancel')
        await assert.rejects(attempt, { name: 'AbortError' });
      else await assert.rejects(attempt, failure);
      const next = await service.prepare('other-admin', 'download');
      await service.cancel('other-admin', next.id);
    }
  );
}

test('closing the dialog before the first poll preserves an active download', async (t) => {
  const { service } = await fixture(t);
  const job = await service.prepare('admin', 'download');
  const finish = Promise.withResolvers();
  const download = service.download('admin', job.id, async (_, stream) => {
    await finish.promise;
    for await (const block of stream) assert.ok(block.length);
  });
  try {
    await assert.rejects(service.cancel('admin', job.id), { audioStatus: 409 });
    await assert.rejects(service.prepare('other-admin', 'download'), {
      audioStatus: 409,
    });
  } finally {
    finish.resolve();
    await download;
  }
  assert.equal(service.progress('admin', job.id).complete, true);
});

test('an overlapping retry shares only the same authorized restore block', async (t) => {
  const { service, repo, file, bytes } = await fixture(t);
  const download = await service.prepare('admin', 'download');
  const pieces = [];
  await service.download('admin', download.id, async (_, stream) => {
    for await (const block of stream) pieces.push(block);
  });
  await fs.unlink(file);
  const { id, next } = await service.prepare(
    'admin',
    'restore',
    pieces[0],
    download.total
  );
  const writing = Promise.withResolvers();
  const finish = Promise.withResolvers();
  let writes = 0;
  repo.owns = async () => {
    writes++;
    writing.resolve();
    return finish.promise;
  };
  const append = (user, offset) => service.append(user, id, offset, pieces[1]);
  const first = append('admin', next.offset);
  await writing.promise;
  let retry;
  try {
    await assert.rejects(append('other-admin', next.offset), {
      audioStatus: 404,
    });
    await assert.rejects(append('admin', next.offset + 1), {
      audioStatus: 409,
    });
    retry = append('admin', next.offset);
  } finally {
    finish.resolve(true);
  }
  const [original, repeated] = await Promise.all([first, retry]);
  assert.deepEqual(repeated, original);
  assert.equal(original.restored, 1);
  assert.equal(writes, 1);
  assert.deepEqual(await fs.readFile(file), bytes);
  await service.cancel('admin', id);
});
