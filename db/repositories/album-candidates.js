/** @typedef {{snapshot: string, token: string}} CandidateCursor */

/**
 * Read the cursor and candidates in the same PostgreSQL snapshot. A transaction
 * can commit after a higher xid, so a simple MAX(xid) loses edits.
 * @param {import('../types').DbFacade} db
 * @param {CandidateCursor | null} [previous]
 * @returns {Promise<{cursor: CandidateCursor | null, rows: import('pg').QueryResultRow[], full: boolean}>}
 */
async function readCandidates(db, previous) {
  const delta = previous
    ? `WHERE candidate_xid >= pg_snapshot_xmin($1::pg_snapshot)
         AND NOT pg_visible_in_snapshot(candidate_xid, $1::pg_snapshot)`
    : `WHERE artist <> '' AND album <> ''`;
  const { rows } = await db.raw(
    `SELECT NULL::integer AS id, NULL::text AS album_id, NULL::text AS artist,
            NULL::text AS album, NULL::boolean AS has_cover,
            pg_current_snapshot()::text AS snapshot, token
       FROM public.album_candidate_reset
     UNION ALL
     SELECT id, album_id, artist, album, cover_image IS NOT NULL, NULL, NULL
       FROM albums ${delta}`,
    previous ? [previous.snapshot] : [],
    { retryable: true }
  );
  const marker = rows.find((row) => row.snapshot);
  const cursor = marker?.token
    ? { snapshot: marker.snapshot, token: marker.token }
    : null;
  if (previous && cursor?.token !== previous.token)
    return readCandidates(db, null);
  return {
    cursor,
    rows: rows.filter((row) => row !== marker),
    full: !previous,
  };
}

module.exports = { readCandidates };
