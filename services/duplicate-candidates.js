const { readCandidates } = require('../db/repositories/album-candidates');
const { prepareCandidate } = require('../utils/fuzzy-match');

const MAX_ENTRIES = 50000;
const MAX_TEXT_UNITS = 4000000;

function textUnits(row) {
  return row.artist.length + row.album.length + (row.album_id?.length || 0);
}

function createDuplicateCandidates({
  db,
  maxEntries = MAX_ENTRIES,
  maxText = MAX_TEXT_UNITS,
}) {
  let cache;
  async function refresh() {
    const previous = cache;
    const { cursor, rows, full } = await readCandidates(db, previous?.cursor);
    if (!cursor || (full && rows.length > maxEntries)) {
      if (cache === previous) cache = undefined;
      return rows.sort(byCandidateId);
    }
    if (!full && !rows.length) {
      if (cache === previous) cache = { ...previous, cursor };
      return previous.ordered;
    }

    // Copy on change: concurrent readers keep a coherent snapshot. A slow
    // refresh must never replace a newer cache with an older snapshot.
    const byId = full ? new Map() : new Map(previous.byId);
    let units = full ? 0 : previous.units;
    for (const row of rows) {
      const old = byId.get(row.id);
      if (old) units -= textUnits(old);
      if (!row.artist || !row.album) {
        byId.delete(row.id);
        continue;
      }
      units += textUnits(row);
      byId.set(row.id, row);
    }
    // Over budget, score every raw candidate and retain nothing between calls.
    const retain = byId.size <= maxEntries && units <= maxText;
    if (retain) {
      for (const row of rows) {
        if (byId.has(row.id)) byId.set(row.id, prepareCandidate(row));
      }
    }
    // Equal scores retain candidate order, including after an incremental edit.
    const ordered = Array.from(byId.values()).sort(byCandidateId);
    if (cache === previous)
      cache = retain ? { byId, ordered, units, cursor } : undefined;
    return ordered;
  }
  return refresh;
}

function byCandidateId(a, b) {
  return a.id - b.id;
}

module.exports = { createDuplicateCandidates };
