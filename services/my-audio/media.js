const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { createInterface } = require('node:readline');
const { promisify } = require('node:util');
const { pipeline } = require('node:stream/promises');
const { createWriteStream } = require('node:fs');
const { stat } = require('node:fs/promises');
const path = require('node:path');
const { openPromise } = require('yauzl');

const run = promisify(execFile);
const MAX_BYTES = 2_000_000_000;
const MAX_TRACKS = 150;
const MAX_SECONDS = 3 * 3600;
const audio = /\.(flac|mp3|m4a|aac|alac|wav|aiff?|ogg|opus|oga)$/i;
// Restrict probes and decoding to single-file audio, excluding network and playlist inputs.
const inputOptions = [
  '-v',
  'error',
  '-protocol_whitelist',
  'file',
  '-format_whitelist',
  'flac,mp3,mov,aac,wav,aiff,ogg',
  '-threads',
  '1',
];

function isUploadName(name) {
  return audio.test(name) || /\.zip$/i.test(name);
}

function check(condition, message, status = 400) {
  if (!condition)
    throw Object.assign(new Error(message), { audioStatus: status });
}

async function unpack(file, dir, out, signal) {
  const zip = await openPromise(file.path);
  try {
    check(zip.entryCount <= 500, 'Too many ZIP entries');
    for await (const entry of zip.eachEntry()) {
      const name = path.basename(entry.fileName);
      if (
        !audio.test(name) ||
        name.startsWith('.') ||
        entry.fileName.startsWith('__MACOSX/')
      )
        continue;
      check(!entry.isEncrypted(), 'Encrypted ZIP files are unsupported');
      // Never use archive paths as destinations. yauzl verifies expanded sizes.
      const dest = path.join(dir, randomUUID());
      out.add(name, dest, entry.uncompressedSize);
      await pipeline(
        await zip.openReadStreamPromise(entry),
        createWriteStream(dest, { flags: 'wx' }),
        { signal }
      );
    }
  } finally {
    zip.close();
  }
}

async function expand(files, dir, signal) {
  const items = [];
  let total = 0;
  const out = {
    add(name, source, bytes) {
      total += bytes;
      check(
        total <= MAX_BYTES && items.length < MAX_TRACKS,
        'Use at most 150 tracks and 2 GB of expanded audio'
      );
      items.push({ name, source });
    },
  };
  for (const file of files) {
    if (/\.zip$/i.test(file.originalname)) await unpack(file, dir, out, signal);
    else {
      check(audio.test(file.originalname), 'Unsupported audio format');
      out.add(file.originalname, file.path, file.size);
    }
  }
  check(items.length, 'No audio files found');
  return items;
}

async function probe(source, signal) {
  const { stdout } = await run(
    'ffprobe',
    [
      ...inputOptions,
      '-select_streams',
      'a:0',
      '-show_entries',
      'stream=codec_name,duration:format=duration:format_tags=title,track,disc:stream_tags=title,track,disc',
      '-of',
      'json',
      source,
    ],
    { timeout: 15000, signal }
  );
  const { streams, format } = JSON.parse(stdout);
  const stream = streams[0];
  const seconds = Number(stream?.duration || format.duration);
  check(
    stream && seconds > 0 && seconds <= MAX_SECONDS,
    'Invalid recording or track longer than three hours'
  );
  const tags = { ...format.tags, ...stream.tags };
  return {
    duration: Math.round(seconds * 1000),
    tags: Object.fromEntries(
      Object.entries(tags).map(([key, v]) => [key.toLowerCase(), v])
    ),
  };
}

async function inspect(files, dir, signal) {
  const items = await expand(files, dir, signal);
  for (const item of items) {
    const { tags, duration } = await probe(item.source, signal);
    const stem = path.parse(item.name).name;
    const prefix = stem.match(/^\s*(\d{1,3})[ ._-]+/);
    Object.assign(item, {
      duration,
      disc: parseInt(tags.disc, 10) || 1,
      position: parseInt(tags.track || prefix?.[1], 10) || 0,
      title: (tags.title || stem.slice(prefix?.[0].length || 0) || stem)
        .trim()
        .slice(0, 300),
    });
  }
  return items;
}

async function convert(source, dest, onProgress) {
  const task = run(
    'ffmpeg',
    [
      '-nostdin',
      '-xerror',
      '-nostats',
      '-progress',
      'pipe:1',
      ...inputOptions,
      '-i',
      source,
      '-map',
      '0:a:0',
      '-map_metadata',
      '-1',
      '-map_chapters',
      '-1',
      '-ac',
      '2',
      '-ar',
      '48000',
      '-c:a',
      'aac',
      '-b:a',
      '256k',
      '-threads',
      '1',
      '-movflags',
      '+faststart',
      '-t',
      String(MAX_SECONDS + 1),
      dest,
    ],
    { timeout: 600000, killSignal: 'SIGKILL' }
  );
  const lines = createInterface({ input: task.child.stdout });
  lines.on('line', (line) => {
    const match = /^out_time_us=(\d+)$/.exec(line);
    if (match) onProgress?.(Number(match[1]) / 1000);
  });
  await task;
  const { duration } = await probe(dest);
  return { duration, bytes: (await stat(dest)).size };
}

module.exports = {
  inspect,
  convert,
  check,
  isUploadName,
  MAX_BYTES,
  MAX_TRACKS,
};
