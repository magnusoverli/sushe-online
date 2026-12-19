const { reorderItems } = require('./write/reorder-items');
const {
  LOCK_NAMESPACES,
  acquireTransactionLocks,
} = require('../../db/advisory-locks');
const { prepareExplicitCovers } = require('./cover-preparation');
const { withListTransaction, recordAggregateYears } = require('./transaction');
const { validateAndCompactOrder } = require('./write/validate-order');
const { checkRevision, readRevision } = require('./revision');

function preserveDisqualificationState(albums, existingItems) {
  const byItemId = new Map(existingItems.map((item) => [item._id, item]));
  const byAlbumId = new Map(existingItems.map((item) => [item.album_id, item]));
  return albums.map((album) => {
    const existing = byItemId.get(album._id) || byAlbumId.get(album.album_id);
    const identity = byAlbumId.get(album.album_id);
    const { _id: _submittedId, ...fields } = album;
    const identified = { ...fields, ...(identity && { _id: identity._id }) };
    if (Object.hasOwn(album, 'is_disqualified') || !existing) return identified;
    return {
      ...identified,
      is_disqualified: existing.is_disqualified === true,
      disqualification_reason: existing.disqualification_reason || null,
    };
  });
}

// eslint-disable-next-line max-lines-per-function -- Coordinates list creation and item mutations around one transactional dependency set
function createListWriteOperations(deps = {}) {
  const {
    db,
    TransactionAbort,
    crypto,
    managementOperations,
    itemOperations,
    triggerAlbumBackgroundFetches,
    findListByIdOrThrow,
    findOrCreateYearGroup,
    findOrCreateUncategorizedGroup,
    acquireYearLocks,
    validateMainListNotLocked,
    logger,
  } = deps;

  if (!db) throw new Error('db is required');
  if (!TransactionAbort) throw new Error('TransactionAbort is required');
  if (!crypto) throw new Error('crypto is required');
  if (!managementOperations)
    throw new Error('managementOperations is required');
  if (!itemOperations) throw new Error('itemOperations is required');
  if (typeof findListByIdOrThrow !== 'function') {
    throw new Error('findListByIdOrThrow is required');
  }
  if (typeof findOrCreateYearGroup !== 'function') {
    throw new Error('findOrCreateYearGroup is required');
  }
  if (typeof findOrCreateUncategorizedGroup !== 'function') {
    throw new Error('findOrCreateUncategorizedGroup is required');
  }
  if (typeof acquireYearLocks !== 'function') {
    throw new Error('acquireYearLocks is required');
  }
  if (typeof validateMainListNotLocked !== 'function') {
    throw new Error('validateMainListNotLocked is required');
  }

  async function createList(
    userId,
    { name, groupId: requestGroupId, year, albums: rawAlbums, isMain = false }
  ) {
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      throw new TransactionAbort(400, { error: 'List name is required' });
    }
    if (rawAlbums !== undefined && !Array.isArray(rawAlbums))
      throw new TransactionAbort(400, { error: 'Albums must be an array' });

    const trimmedName = name.trim();
    const listId = crypto.randomBytes(12).toString('hex');
    const timestamp = new Date();

    await prepareExplicitCovers(rawAlbums, TransactionAbort);

    let observationResult = { sourceObservationResults: [], warnings: [] };
    const listYear = await withListTransaction(db, userId, async (client) => {
      let resultYear = null;
      let groupIdInternal;

      if (requestGroupId) {
        const groupResult = await client.query(
          `SELECT id, year FROM list_groups WHERE _id = $1 AND user_id = $2`,
          [requestGroupId, userId]
        );
        if (groupResult.rows.length === 0) {
          throw new TransactionAbort(400, { error: 'Invalid group' });
        }
        groupIdInternal = groupResult.rows[0].id;
        resultYear = groupResult.rows[0].year;
      } else if (year !== undefined && year !== null) {
        const yearGroup = await findOrCreateYearGroup(client, userId, year);
        groupIdInternal = yearGroup.groupId;
        resultYear = yearGroup.year;
      } else {
        groupIdInternal = await findOrCreateUncategorizedGroup(client, userId);
      }

      if (isMain && !resultYear) {
        throw new TransactionAbort(400, {
          error: 'A main list must be assigned to a year',
        });
      }
      if (isMain) {
        await acquireYearLocks(client, [resultYear]);
        await validateMainListNotLocked(
          client,
          resultYear,
          true,
          'create main list'
        );
      }

      await managementOperations.checkDuplicateListName(
        client,
        userId,
        trimmedName,
        groupIdInternal
      );

      await acquireTransactionLocks(client, LOCK_NAMESPACES.LISTS_GROUP, [
        groupIdInternal,
      ]);

      const maxListOrder = await client.query(
        `SELECT COALESCE(MAX(sort_order), -1) + 1 as next_order FROM lists WHERE group_id = $1`,
        [groupIdInternal]
      );

      if (isMain) {
        await client.query(
          `UPDATE lists SET is_main = FALSE, updated_at = NOW()
            WHERE user_id = $1 AND is_main
             AND id IN (
               SELECT l.id FROM lists l
               LEFT JOIN list_groups g ON l.group_id = g.id
               WHERE l.user_id = $1 AND (l.year = $2 OR g.year = $2)
             )`,
          [userId, resultYear]
        );
      }

      await client.query(
        `INSERT INTO lists (_id, user_id, name, year, group_id, is_main, sort_order, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          listId,
          userId,
          trimmedName,
          resultYear,
          groupIdInternal,
          isMain,
          maxListOrder.rows[0].next_order,
          timestamp,
          timestamp,
        ]
      );

      if (rawAlbums && Array.isArray(rawAlbums)) {
        observationResult = await itemOperations.insertListItems(
          client,
          listId,
          rawAlbums,
          timestamp
        );
      }

      if (isMain) recordAggregateYears(client, resultYear);
      return resultYear;
    });

    logger?.info('List created', {
      userId,
      listId,
      listName: trimmedName,
      year: listYear,
      isMain,
      albumCount: rawAlbums?.length || 0,
    });

    if (typeof triggerAlbumBackgroundFetches === 'function') {
      triggerAlbumBackgroundFetches(observationResult.backgroundItems);
    }

    return {
      listId,
      name: trimmedName,
      year: listYear,
      isMain,
      groupId: requestGroupId || null,
      count: rawAlbums?.length || 0,
      sourceObservationResults: observationResult.sourceObservationResults,
      warnings: observationResult.warnings,
    };
  }

  async function replaceListItems(listId, userId, rawAlbums, expectedRevision) {
    if (!Array.isArray(rawAlbums))
      throw new TransactionAbort(400, { error: 'Albums must be an array' });
    const timestamp = new Date();
    let list;
    let observationResult = {
      sourceObservationResults: [],
      warnings: [],
      addedItems: [],
    };

    await prepareExplicitCovers(rawAlbums, TransactionAbort);

    await withListTransaction(db, userId, async (client) => {
      list = await findListByIdOrThrow(
        listId,
        userId,
        'modify list items',
        client
      );
      checkRevision(list, expectedRevision);

      await validateMainListNotLocked(
        client,
        list.year,
        list.is_main,
        'modify list items'
      );

      const existingResult = await client.query(
        `SELECT _id, album_id, is_disqualified, disqualification_reason, position
         FROM list_items
         WHERE list_id = $1`,
        [list._id]
      );
      const albums = preserveDisqualificationState(
        rawAlbums,
        existingResult.rows
      );

      observationResult = await itemOperations.insertListItems(
        client,
        list._id,
        albums,
        timestamp,
        existingResult.rows
      );
      if (list.isMain) {
        const oldByAlbum = new Map(
          existingResult.rows.map((row) => [row.album_id, row])
        );
        const rankingChanged =
          observationResult.addedItems.length !== existingResult.rows.length ||
          observationResult.addedItems.some((item, index) => {
            const old = oldByAlbum.get(item.album_id);
            return (
              old?.position !== index + 1 ||
              !!old.is_disqualified !== !!albums[index].is_disqualified
            );
          });
        if (rankingChanged) recordAggregateYears(client, list.year);
      }

      // A PUT consumes its If-Match even when the submitted items are identical.
      // Changed items have already advanced the revision through their triggers.
      await client.query(
        'UPDATE lists SET updated_at = $1 WHERE _id = $2 AND revision = $3',
        [timestamp, list._id, list.revision]
      );
      await readRevision(client, list, 'membership');
    });

    logger?.info('List items replaced', {
      userId,
      listId,
      listName: list.name,
      albumCount: rawAlbums.length,
    });

    if (typeof triggerAlbumBackgroundFetches === 'function') {
      triggerAlbumBackgroundFetches(observationResult.backgroundItems);
    }

    return {
      list,
      count: rawAlbums.length,
      addedItems: observationResult.addedItems,
      sourceObservationResults: observationResult.sourceObservationResults,
      warnings: observationResult.warnings,
    };
  }

  async function incrementalUpdate(
    listId,
    userId,
    { added, removed, updated, expectedRevision, returnItems, matchTitle }
  ) {
    for (const items of [added, removed, updated]) {
      if (items !== undefined && !Array.isArray(items))
        throw new TransactionAbort(400, {
          error: 'List changes must be arrays',
        });
    }
    if (
      added?.some(
        (item) =>
          item?.position != null &&
          (!Number.isSafeInteger(item.position) || item.position < 1)
      )
    ) {
      throw new TransactionAbort(400, {
        error: 'Positions must be positive integers',
      });
    }
    const timestamp = new Date();
    let changeCount = 0;
    const addedItems = [];
    const duplicateAlbums = [];
    const sourceObservationResults = [];
    const warnings = [];
    const backgroundItems = [];
    let savedItems;
    let list;

    await prepareExplicitCovers(added, TransactionAbort);

    await withListTransaction(db, userId, async (client) => {
      list = await findListByIdOrThrow(
        listId,
        userId,
        'modify list items',
        client
      );
      if (
        expectedRevision !== undefined ||
        removed?.length ||
        updated?.length ||
        added?.some((item) => item?.position != null)
      ) {
        checkRevision(list, expectedRevision);
      }

      if (matchTitle) {
        if (
          added?.length !== 1 ||
          !added[0] ||
          typeof added[0].artist !== 'string' ||
          typeof added[0].album !== 'string' ||
          removed?.length ||
          updated?.length
        ) {
          throw new TransactionAbort(400, {
            error: 'Title matching requires a single album addition',
          });
        }
        const [album] = added;
        const { rows } = await client.query(
          `SELECT a.artist,a.album,a.album_id FROM list_items li JOIN albums a USING(album_id)
           WHERE li.list_id=$1`,
          [listId]
        );
        const key = (item) => `${item.artist}::${item.album}`.toLowerCase();
        const duplicate = rows.find(
          (row) => row.album_id === album.album_id || key(row) === key(album)
        );
        if (duplicate) {
          duplicateAlbums.push(duplicate);
          return { status: 'unchanged' };
        }
      }

      changeCount += await itemOperations.processRemovals(
        client,
        list._id,
        removed
      );

      const addResult = await itemOperations.processAdditions(
        client,
        list,
        added,
        timestamp
      );
      addedItems.push(...addResult.addedItems);
      duplicateAlbums.push(...addResult.duplicateAlbums);
      sourceObservationResults.push(...addResult.sourceObservationResults);
      warnings.push(...addResult.warnings);
      backgroundItems.push(...addResult.backgroundItems);
      changeCount += addResult.changeCount;

      changeCount += await itemOperations.processPositionUpdates(
        client,
        list._id,
        updated,
        timestamp
      );
      const compacted = await validateAndCompactOrder(client, list._id);
      if (!changeCount && !compacted) {
        // A duplicate can still enrich canonical metadata or apply an observation.
        if (!backgroundItems.length) return { status: 'unchanged' };
        return;
      }
      if (list.isMain) recordAggregateYears(client, list.year);
      await readRevision(client, list, 'membership', timestamp);
      if (returnItems && addedItems.length) {
        const result = await deps.getListByIdWithItems(listId, userId, {
          client,
          itemIds: addedItems.map((item) => item._id),
        });
        savedItems = result.items;
      }
    });

    logger?.info('List incrementally updated', {
      userId,
      listId,
      listName: list.name,
      added: added?.length || 0,
      removed: removed?.length || 0,
      updated: updated?.length || 0,
      totalChanges: changeCount,
      duplicates: duplicateAlbums?.length || 0,
    });

    if (
      backgroundItems.length &&
      typeof triggerAlbumBackgroundFetches === 'function'
    ) {
      triggerAlbumBackgroundFetches(backgroundItems);
    }

    return {
      list,
      changeCount,
      savedItems,
      addedItems,
      duplicateAlbums,
      sourceObservationResults,
      warnings,
    };
  }

  return {
    createList,
    replaceListItems,
    reorderItems: (listId, userId, order, expectedRevision) =>
      reorderItems(
        {
          db,
          TransactionAbort,
          findListByIdOrThrow,
          logger,
        },
        listId,
        userId,
        order,
        expectedRevision
      ),
    incrementalUpdate,
  };
}

module.exports = {
  createListWriteOperations,
  preserveDisqualificationState,
};
