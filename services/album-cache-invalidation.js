async function invalidateResponseCacheForAlbumUsers({
  db,
  responseCache,
  logger,
  albumIds,
  operation,
  onInvalidate = null,
}) {
  if (
    !responseCache?.invalidate &&
    !responseCache?.invalidateMatching &&
    !onInvalidate
  )
    return 0;

  const ids = Array.from(
    new Set((Array.isArray(albumIds) ? albumIds : [albumIds]).filter(Boolean))
  );
  if (ids.length === 0) return 0;

  try {
    const result = await db.raw(
      `SELECT DISTINCT l.user_id
       FROM lists l
       JOIN list_items li ON li.list_id = l._id
       WHERE li.album_id = ANY($1)`,
      [ids],
      {
        name: `${operation || 'album'}-find-users-with-albums`,
        retryable: true,
      }
    );

    const owners = new Set(result.rows.map((row) => row.user_id));
    if (responseCache?.invalidateMatching) {
      responseCache.invalidateMatching((key) =>
        owners.has(key.slice(key.lastIndexOf(':') + 1))
      );
    } else {
      for (const owner of owners) responseCache?.invalidate?.(`:${owner}`);
    }
    if (onInvalidate) for (const owner of owners) await onInvalidate(owner);
    return result.rows.length;
  } catch (error) {
    logger?.warn('Failed to invalidate response caches for album users', {
      albumIds: ids,
      operation,
      error: error.message,
    });
    return 0;
  }
}

module.exports = { invalidateResponseCacheForAlbumUsers };
