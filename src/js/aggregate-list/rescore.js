/**
 * Client-side re-scoring of the aggregate list with some contributors left
 * out. Mirrors sortAndRankAlbums in services/aggregate-list.js: points are
 * summed per album, ties break on the highest single position, and tied
 * albums share a rank.
 */

/** Sorted, de-duplicated usernames of everyone who voted for any album. */
export function contributorNames(albums = []) {
  const names = new Set();
  for (const album of albums) {
    for (const voter of album.voters || []) names.add(voter.username);
  }
  return [...names].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' })
  );
}

/** Re-scoring needs each voter's points; older snapshots may lack them. */
export function canRescore(albums = []) {
  return albums.every((album) =>
    (album.voters || []).every((v) => Number.isFinite(v.points))
  );
}

function rescoreAlbum(album, excluded) {
  const voters = album.voters
    .filter((v) => !excluded.has(v.username))
    .sort((a, b) => a.position - b.position);
  const positions = voters.map((v) => v.position);
  const total = positions.reduce((sum, p) => sum + p, 0);
  return {
    ...album,
    voters,
    voterCount: voters.length,
    totalPoints: voters.reduce((sum, v) => sum + v.points, 0),
    averagePosition: voters.length
      ? Math.round((total / voters.length) * 100) / 100
      : 0,
    highestPosition: voters.length ? positions[0] : Infinity,
  };
}

function assignRanks(albums) {
  albums.forEach((album, i) => {
    const prev = albums[i - 1];
    const tied =
      prev &&
      prev.totalPoints === album.totalPoints &&
      prev.highestPosition === album.highestPosition;
    album.rank = tied ? prev.rank : i + 1;
  });
  return albums;
}

/**
 * The list ranked as if the excluded contributors had not voted.
 * @param {Array<object>} albums - the official, ranked albums
 * @param {Set<string>} excluded - usernames to leave out
 */
export function rescoreAlbums(albums, excluded) {
  const scored = albums
    .map((album) => rescoreAlbum(album, excluded))
    .filter((album) => album.totalPoints > 0)
    .sort(
      (a, b) =>
        b.totalPoints - a.totalPoints || a.highestPosition - b.highestPosition
    );
  return assignRanks(scored);
}
