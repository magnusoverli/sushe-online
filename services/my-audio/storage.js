const fs = require('node:fs/promises');
const path = require('node:path');
const { constants } = require('node:fs');
const { check } = require('./media');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function audioRoot() {
  return (
    process.env.AUDIO_DIR || path.join(process.env.DATA_DIR || 'data', 'audio')
  );
}

function recordingPath(root, id) {
  check(UUID.test(id), 'Invalid recording identifier');
  return path.resolve(root, id + '.m4a');
}

async function inspectStorage(root, tracks) {
  const missing = new Set(tracks.map((t) => t.id));
  const sizes = new Map(tracks.map((t) => [t.id, t.bytes]));
  const invalid = new Set();
  let orphans = 0;
  let directory;
  try {
    directory = await fs.opendir(root);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  if (directory) {
    for await (const entry of directory) {
      const id = entry.name.slice(0, -4);
      if (!entry.name.endsWith('.m4a') || !UUID.test(id)) continue;
      if (!sizes.has(id)) {
        orphans++;
        continue;
      }
      const stat = await fs.lstat(recordingPath(root, id), {
        throwIfNoEntry: false,
      });
      if (!stat) continue;
      missing.delete(id);
      if (!stat.isFile() || stat.size !== sizes.get(id)) invalid.add(id);
    }
  }
  return {
    missing,
    invalid,
    counts: {
      total: tracks.length,
      missing: missing.size,
      invalid: invalid.size,
      orphans,
    },
  };
}

async function openRecording(root, track) {
  const handle = await fs.open(
    recordingPath(root, track.id),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  );
  try {
    const stat = await handle.stat();
    check(
      stat.isFile() && stat.size === track.bytes,
      'Recording changed during backup',
      409
    );
    return handle;
  } catch (err) {
    await handle.close();
    throw err;
  }
}
module.exports = {
  UUID,
  audioRoot,
  recordingPath,
  inspectStorage,
  openRecording,
};
