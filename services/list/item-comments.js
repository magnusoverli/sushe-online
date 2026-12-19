/**
 * List item comment update helpers.
 *
 * Keeps comment-field update logic centralized so list-service can expose
 * multiple comment endpoints without duplicating transactional SQL flow.
 */

const { buildPartialUpdate } = require('../../utils/query-builder');
const COMMENT_FIELDS = ['comments', 'comments_2'];
const { withListTransaction } = require('./transaction');
const { readRevision, checkRevision } = require('./revision');

function createItemComments(deps = {}) {
  const { db, TransactionAbort, findListByIdOrThrow, logger } = deps;

  if (!db) throw new Error('db is required');
  if (!TransactionAbort) throw new Error('TransactionAbort is required');
  if (!findListByIdOrThrow) throw new Error('findListByIdOrThrow is required');

  async function updateItemComments(
    listId,
    userId,
    identifier,
    patch,
    expectedRevision
  ) {
    const fields = COMMENT_FIELDS.filter((column) =>
      Object.hasOwn(patch ?? {}, column)
    );
    if (
      !fields.length ||
      fields.length !== Object.keys(patch).length ||
      fields.some(
        (key) => patch[key] !== null && typeof patch[key] !== 'string'
      )
    ) {
      throw new TransactionAbort(400, { error: 'Invalid comment value' });
    }
    const { query, values } = buildPartialUpdate(
      'list_items',
      'list_id',
      listId,
      fields.map((column) => ({ column, value: patch[column]?.trim() || null }))
    );

    const result = await withListTransaction(db, userId, async (client) => {
      const list = await findListByIdOrThrow(
        listId,
        userId,
        'update comments',
        client
      );
      if (expectedRevision !== undefined) checkRevision(list, expectedRevision);

      const updateResult = await client.query(
        `${query} AND album_id = $${values.length + 1} RETURNING _id`,
        [...values, identifier]
      );

      if (updateResult.rowCount === 0) {
        throw new TransactionAbort(404, {
          error: 'Album not found in list',
        });
      }
      await readRevision(client, list, 'private');
      return { listId: list._id, revision: list.revision };
    });

    logger?.info('Comments updated', { userId, listId, identifier });
    return result;
  }

  return {
    updateItemComments,
  };
}

module.exports = {
  createItemComments,
};
