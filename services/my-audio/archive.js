const {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} = require('node:crypto');
const { check } = require('./media');
const { CHUNK_BYTES } = require('./chunks');
const { openRecording } = require('./storage');

// v1: magic + uint32 BE header size + sealed inventory + sealed audio blocks.
// Each block is independently authenticated before any plaintext reaches disk.
const MAGIC = Buffer.from('SUSHEA01');
const PREFIX = MAGIC.length + 4;
const IV = 12;
const TAG = 16;
const OVERHEAD = IV + TAG;
const BLOCK = CHUNK_BYTES - OVERHEAD;
const MAX_HEADER = CHUNK_BYTES;
const INVALID =
  'Cannot verify this audio backup. Check the file and the database recovery key.';

function seal(key, aad, data) {
  const iv = randomBytes(IV);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  return Buffer.concat([
    iv,
    cipher.update(data),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}

function unseal(key, aad, data) {
  try {
    const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, IV));
    cipher.setAAD(aad);
    cipher.setAuthTag(data.subarray(-TAG));
    return Buffer.concat([
      cipher.update(data.subarray(IV, -TAG)),
      cipher.final(),
    ]);
  } catch {
    check(false, INVALID);
  }
}

function blockIdentity(archiveId, track, position) {
  return Buffer.from(
    JSON.stringify([archiveId, track.id, track.user_id, track.bytes, position])
  );
}

function storedSize(bytes) {
  return bytes + Math.ceil(bytes / BLOCK) * OVERHEAD;
}

function readHeader(key, header, size) {
  check(
    Buffer.isBuffer(header) &&
      header.length >= PREFIX + OVERHEAD &&
      header.subarray(0, MAGIC.length).equals(MAGIC) &&
      header.readUInt32BE(MAGIC.length) === header.length &&
      header.length <= MAX_HEADER,
    INVALID
  );
  const data = unseal(key, MAGIC, header.subarray(PREFIX));
  const { archiveId, entries } = JSON.parse(data.toString());
  let offset = header.length;
  const files = new Map();
  for (const [id, bytes, included] of entries) {
    files.set(id, { bytes, included, offset });
    if (included) offset += storedSize(bytes);
  }
  check(
    Number.isSafeInteger(size) && size === offset,
    'Audio backup is incomplete or has the wrong size.'
  );
  return { archiveId, files };
}

function planDownload(key, tracks, previous) {
  const archiveId = randomUUID();
  const selected = [];
  let bytes = 0;
  // Replacing a recording always allocates a new UUID. Keep the entire inventory
  // in every header so the next backup only needs the latest file's header.
  const entries = tracks.map((track) => {
    check(track.bytes > 0, 'Invalid recording size.', 409);
    const include = previous?.files.get(track.id)?.bytes !== track.bytes;
    if (include) {
      selected.push(track);
      bytes += storedSize(track.bytes);
    }
    return [track.id, track.bytes, include];
  });
  check(
    selected.length,
    previous
      ? 'No new recordings since that backup.'
      : 'There are no recordings to back up.',
    409
  );
  const sealed = seal(
    key,
    MAGIC,
    Buffer.from(JSON.stringify({ archiveId, entries }))
  );
  const header = Buffer.alloc(PREFIX + sealed.length);
  check(
    header.length <= MAX_HEADER,
    'Audio backup index exceeds the supported size.',
    413
  );
  MAGIC.copy(header);
  header.writeUInt32BE(header.length, MAGIC.length);
  sealed.copy(header, PREFIX);
  return { archiveId, header, selected, total: header.length + bytes };
}

async function* downloadBlocks(root, key, plan) {
  yield plan.header;
  for (const track of plan.selected) {
    const handle = await openRecording(root, track);
    let finalBlock;
    try {
      for (let pos = 0; pos < track.bytes; pos += BLOCK) {
        const data = Buffer.allocUnsafe(Math.min(BLOCK, track.bytes - pos));
        let used = 0;
        while (used < data.length) {
          const { bytesRead } = await handle.read(
            data,
            used,
            data.length - used
          );
          check(bytesRead, 'Recording changed during backup', 409);
          used += bytesRead;
        }
        const block = seal(
          key,
          blockIdentity(plan.archiveId, track, pos),
          data
        );
        // A client may close immediately after receiving Content-Length bytes.
        // Close the file before releasing the final bytes of the response.
        if (pos + data.length === track.bytes) finalBlock = block;
        else yield block;
      }
    } finally {
      await handle.close();
    }
    yield finalBlock;
  }
}

function nextBlock(track, position) {
  return {
    offset: track.offset + position + Math.floor(position / BLOCK) * OVERHEAD,
    length: Math.min(BLOCK, track.bytes - position) + OVERHEAD,
  };
}

function decodeBlock(key, archiveId, track, position, data) {
  check(
    Buffer.isBuffer(data) && data.length === nextBlock(track, position).length,
    INVALID
  );
  return unseal(key, blockIdentity(archiveId, track, position), data);
}

module.exports = {
  MAX_HEADER,
  storedSize,
  readHeader,
  planDownload,
  downloadBlocks,
  nextBlock,
  decodeBlock,
};
