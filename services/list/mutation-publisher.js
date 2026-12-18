const { invalidateViews } = require('../view-invalidation');

function affectedViews(changes, years, albumIds) {
  const known =
    changes.length &&
    changes.every((change) =>
      ['private', 'membership', 'order', 'visible'].includes(change.kind)
    );
  const shared =
    !known ||
    years.length > 0 ||
    albumIds.length > 0 ||
    changes.some((change) => change.kind === 'visible');
  return {
    listIds:
      known && !albumIds.length
        ? new Set(changes.map((change) => change.listId))
        : null,
    presence: shared || changes.some((change) => change.kind !== 'private'),
    shared,
  };
}

function createListMutationPublisher({
  db,
  responseCache,
  triggerAggregateListRecompute,
  getBroadcast,
  logger,
}) {
  async function recipients(albumIds) {
    if (albumIds.length && db) {
      try {
        const { rows } = await db.raw(
          `SELECT DISTINCT l.user_id,li.album_id FROM lists l JOIN list_items li ON li.list_id = l._id
           WHERE li.album_id = ANY($1::text[])`,
          [albumIds],
          { retryable: true }
        );
        return rows;
      } catch (error) {
        responseCache?.clear?.();
        logger.warn('Failed to resolve changed album owners', {
          error: error.message,
        });
      }
    }
    return [];
  }
  return async ({
    userId,
    years,
    changes = [],
    albumIds = [],
    taxonomy = new Map(),
  }) => {
    try {
      const rows = albumIds.length ? await recipients(albumIds) : [];
      const users = new Set([userId, ...rows.map((row) => row.user_id)]);
      const views = affectedViews(changes, years, albumIds);
      invalidateViews(responseCache, { users, ...views });
      for (const year of years) triggerAggregateListRecompute(year);
      const broadcast = getBroadcast();
      for (const { user_id, album_id } of rows) {
        if (taxonomy.has(album_id))
          broadcast?.albumTaxonomyUpdated?.(
            user_id,
            album_id,
            taxonomy.get(album_id)
          );
      }
      for (const owner of users) {
        if (owner !== userId) broadcast?.libraryUpdated?.(owner);
      }
      if (changes.length) {
        for (const change of changes)
          broadcast?.listUpdated(userId, change.listId, {
            revision: change.revision,
            ...(change.kind === 'private' && { privateEdit: true }),
          });
      } else broadcast?.libraryUpdated(userId);
      if (views.shared) broadcast?.sharedViewsUpdated?.();
    } catch (error) {
      // Persistence succeeded. Never ask a caller to retry a committed write
      // because notification transport failed; reconnect refreshes the library.
      logger.error('List mutation publication failed', {
        userId,
        error: error.message,
      });
    }
  };
}
module.exports = { createListMutationPublisher };
