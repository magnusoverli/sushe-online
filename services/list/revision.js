const { TransactionAbort } = require('../../db/transaction');
const { recordListContentChange } = require('./transaction');

function checkRevision(list, expected) {
  if (expected === undefined || expected === null) {
    throw new TransactionAbort(428, {
      error: 'Reload this list before saving.',
      code: 'LIST_REVISION_REQUIRED',
    });
  }
  if (String(expected) !== String(list.revision)) {
    throw new TransactionAbort(412, {
      error:
        'This list changed on another device. Your edits were not saved; reload and reconcile them before retrying.',
      code: 'LIST_CONFLICT',
    });
  }
}

async function readRevision(client, list, kind, touchAt = null) {
  const { rows } = touchAt
    ? await client.query(
        'UPDATE lists SET updated_at = $1 WHERE _id = $2 RETURNING revision',
        [touchAt, list._id]
      )
    : await client.query('SELECT revision FROM lists WHERE _id = $1', [
        list._id,
      ]);
  list.revision = String(rows[0].revision);
  recordListContentChange(client, list, kind);
}

module.exports = { checkRevision, readRevision };
