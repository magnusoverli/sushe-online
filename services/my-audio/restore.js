const fs = require('node:fs/promises');
const path = require('node:path');
const { check } = require('./media');
const { decodeBlock, nextBlock, storedSize } = require('./archive');
const { recordingPath } = require('./storage');

function createAudioRestore({ root, repo, key, header, tracks, storage }) {
  const pending = [];
  let total = 0;
  for (const track of tracks) {
    const file = header.files.get(track.id);
    if (!file?.included || !storage.missing.has(track.id)) continue;
    check(
      file.bytes === track.bytes,
      'The database and audio backup differ.',
      409
    );
    pending.push({ ...track, offset: file.offset });
    total += storedSize(track.bytes);
  }

  let index = 0;
  let position = 0;
  let received = 0;
  let lastOffset;
  let restored = 0;
  let dir;
  const status = () => ({
    restored,
    total,
    received,
    next: pending[index] ? nextBlock(pending[index], position) : null,
  });

  async function discard() {
    if (dir) await fs.rm(dir, { recursive: true, force: true });
    dir = undefined;
  }

  async function publish(track, temp) {
    // Never replace a live file, including one created by a concurrent restore.
    if (await repo.owns(track.user_id, track.id)) {
      try {
        await fs.link(temp, recordingPath(root, track.id));
        restored++;
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    await discard();
    index++;
    position = 0;
  }

  async function append(offset, data) {
    // A retry after losing the response must not write the same block twice.
    if (offset === lastOffset) return status();
    const track = pending[index];
    check(
      track && nextBlock(track, position).offset === offset,
      'Unexpected audio backup block.',
      409
    );
    const plain = decodeBlock(key, header.archiveId, track, position, data);
    if (!dir) {
      await fs.mkdir(root, { recursive: true, mode: 0o700 });
      // The regular audio maintenance pass also reaps these on process exit.
      dir = await fs.mkdtemp(path.join(root, 'upload-'));
    }
    const temp = path.join(dir, 'recording');
    const handle = await fs.open(temp, position ? 'a' : 'wx', 0o600);
    try {
      await handle.writeFile(plain);
      position += plain.length;
      if (position === track.bytes) await handle.sync();
    } finally {
      await handle.close();
    }
    if (position === track.bytes) await publish(track, temp);
    received += data.length;
    lastOffset = offset;
    return status();
  }
  return { append, status, discard };
}
module.exports = { createAudioRestore };
