/** @param {import('../types').DbFacade} db */
function createAudioRepository(db) {
  /** @param {string} userId */
  async function library(userId) {
    const { rows } = await db.raw(
      `SELECT t.id, t.album_id, a.artist, a.album, t.disc, t.position, t.title, t.duration_ms, t.bytes
      FROM audio_tracks t JOIN albums a USING(album_id)
      WHERE t.user_id=$1 ORDER BY a.artist,a.album,t.disc,t.position`,
      [userId]
    );
    return rows;
  }

  async function settings() {
    return (await db.raw('SELECT quota_mb FROM audio_settings')).rows[0];
  }

  async function stats() {
    return (
      await db.raw(
        'SELECT count(*)::int AS tracks, COALESCE(sum(bytes),0)::float8 AS bytes FROM audio_tracks'
      )
    ).rows[0];
  }

  /** @param {string} albumId */
  async function album(albumId) {
    return (
      await db.raw('SELECT tracks,artist,album FROM albums WHERE album_id=$1', [
        albumId,
      ])
    ).rows[0];
  }

  /** @param {string} albumId @param {object[]} tracks */
  async function contribute(albumId, tracks) {
    const result = await db.raw(
      `UPDATE albums SET tracks=$2,tracks_contributed=true,updated_at=now()
      WHERE album_id=$1 AND (tracks IS NULL OR tracks::text IN ('[]','null'))`,
      [albumId, JSON.stringify(tracks)]
    );
    return result.rowCount === 1;
  }

  /** @param {string} userId @param {string} albumId @param {{disc:number,position:number,bytes:number,id:string,title:string,duration:number}} track */
  async function save(userId, albumId, track) {
    return db.withTransaction(async (client) => {
      // Serialize quota checks even if two workers are finishing uploads.
      await client.query('SELECT _id FROM users WHERE _id=$1 FOR UPDATE', [
        userId,
      ]);
      const { rows } = await client.query(
        `SELECT COALESCE(sum(bytes),0) + $5::bigint <=
        (SELECT quota_mb::bigint * 1000000 FROM audio_settings) AS fits
        FROM audio_tracks WHERE user_id=$1 AND NOT (album_id=$2 AND disc=$3 AND position=$4)`,
        [userId, albumId, track.disc, track.position, track.bytes]
      );
      if (!rows[0].fits) return false;
      await client.query(
        `INSERT INTO audio_tracks(user_id,album_id,disc,position,id,title,duration_ms,bytes)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT(user_id,album_id,disc,position) DO UPDATE SET
        id=EXCLUDED.id,title=EXCLUDED.title,duration_ms=EXCLUDED.duration_ms,bytes=EXCLUDED.bytes`,
        [
          userId,
          albumId,
          track.disc,
          track.position,
          track.id,
          track.title,
          track.duration,
          track.bytes,
        ]
      );
      return true;
    });
  }

  /** @param {string} userId @param {string} id */
  async function owns(userId, id) {
    return (
      (
        await db.raw('SELECT 1 FROM audio_tracks WHERE user_id=$1 AND id=$2', [
          userId,
          id,
        ])
      ).rowCount === 1
    );
  }

  /** @param {string} userId @param {string} id */
  async function remove(userId, id) {
    return (
      (
        await db.raw('DELETE FROM audio_tracks WHERE user_id=$1 AND id=$2', [
          userId,
          id,
        ])
      ).rowCount === 1
    );
  }

  /** @param {(id:string)=>Promise<void>} unlink */
  async function cleanup(unlink) {
    const { rows } = await db.raw('SELECT id FROM audio_removals LIMIT 500');
    if (!rows.length) return;
    for (const row of rows) await unlink(row.id);
    await db.raw('DELETE FROM audio_removals WHERE id=ANY($1::uuid[])', [
      rows.map((r) => r.id),
    ]);
  }

  return {
    inventory: async () =>
      (await db.raw('SELECT id, user_id, bytes FROM audio_tracks ORDER BY id'))
        .rows,
    backupKey: async () =>
      (await db.raw('SELECT backup_key FROM audio_settings')).rows[0]
        .backup_key,
    library,
    settings,
    stats,
    album,
    contribute,
    save,
    owns,
    remove,
    cleanup,
    setQuota: (/** @type {number} */ quota) =>
      db.raw('UPDATE audio_settings SET quota_mb=$1', [quota]),
  };
}
module.exports = { createAudioRepository };
