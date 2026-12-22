const { check } = require('./media');
const validNumber = (n) => Number.isInteger(n) && n > 0 && n <= 999;

function validateReview(items, rows) {
  check(
    Array.isArray(rows) && rows.length === items.length,
    'Review all files'
  );
  const seen = new Set();
  const slots = new Set();
  return rows
    .map((row) => {
      const { index, disc, position, title } = row || {};
      check(
        Number.isInteger(index) &&
          index >= 0 &&
          index < items.length &&
          !seen.has(index),
        'Invalid file selection'
      );
      const slot = disc + '-' + position;
      check(
        validNumber(disc) && validNumber(position) && !slots.has(slot),
        'Each track needs a unique disc and track number (1–999)'
      );
      check(
        typeof title === 'string' &&
          title.trim() &&
          title.length <= 300 &&
          !/\p{Cc}/u.test(title),
        'Invalid track title'
      );
      slots.add(slot);
      seen.add(index);
      return { ...items.at(index), title: title.trim(), disc, position };
    })
    .sort((a, b) => a.disc - b.disc || a.position - b.position);
}

function preview(job) {
  return {
    id: job.id,
    albumId: job.albumId,
    album: job.album,
    artist: job.artist,
    tracks: job.tracks,
    items: job.items.map(
      ({ name, title, position, disc, duration }, index) => ({
        name,
        title,
        position,
        disc,
        duration,
        index,
      })
    ),
  };
}

module.exports = { validateReview, preview };
