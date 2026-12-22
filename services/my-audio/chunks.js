const { appendFile } = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { check, isUploadName, MAX_BYTES, MAX_TRACKS } = require('./media');

const CHUNK_BYTES = 8 * 1024 * 1024;
const MAX_NAME_LENGTH = 255;

// Number chunks across the selection, splitting each file independently.
// Only server-generated names are used for disk access.
function createTransfer(entries, dir) {
  check(
    Array.isArray(entries) &&
      entries.length > 0 &&
      entries.length <= MAX_TRACKS,
    'Choose up to 150 files'
  );
  let total = 0;
  const chunks = [];
  const files = entries.map((entry) => {
    const { name, size } = entry || {};
    check(
      typeof name === 'string' &&
        name.length <= MAX_NAME_LENGTH &&
        !/[\\/\p{Cc}]/u.test(name) &&
        isUploadName(name),
      'Invalid file name or unsupported audio format'
    );
    check(Number.isSafeInteger(size) && size > 0, 'Invalid file size');
    total += size;
    check(total <= MAX_BYTES, 'Select files up to 2 GB', 413);
    const file = {
      originalname: name,
      size,
      path: path.join(dir, randomUUID()),
    };
    for (let left = size; left > 0; left -= CHUNK_BYTES) {
      chunks.push({ path: file.path, bytes: Math.min(left, CHUNK_BYTES) });
    }
    return file;
  });
  return { files, chunks, next: 0, total, received: 0 };
}

async function appendChunk(transfer, index, data) {
  const chunk = transfer.chunks[index];
  check(
    Number.isSafeInteger(index) && chunk && index <= transfer.next,
    'Unexpected upload chunk',
    409
  );
  check(
    Buffer.isBuffer(data) && data.length === chunk.bytes,
    'Wrong upload chunk size'
  );
  // A successful write can be followed by a lost HTTP response.
  if (index < transfer.next) return;
  await appendFile(chunk.path, data, { mode: 0o600 });
  transfer.received += chunk.bytes;
  transfer.next++;
}

module.exports = { createTransfer, appendChunk, CHUNK_BYTES };
