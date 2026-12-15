// Gothic Precision becomes the interface for everyone. Until now every user
// started on 'classic' and Gothic was opt-in; it only existed for a day, so
// 'classic' can't be told apart from "never chose". Move every user over and
// make Gothic the default for new accounts. Anyone can still switch back to
// Classic in Settings. Values are frozen here on purpose.
const logger = require('../../../utils/logger');

const NEW_DEFAULT = 'gothic';

async function up(client) {
  await client.query(
    `ALTER TABLE users ALTER COLUMN ui_variant SET DEFAULT '${NEW_DEFAULT}'`
  );
  const result = await client.query(
    'UPDATE users SET ui_variant = $1 WHERE ui_variant IS DISTINCT FROM $1',
    [NEW_DEFAULT]
  );
  logger.info('Moved every user to the Gothic Precision interface', {
    migration: '094_gothic_default_interface',
    users: result.rowCount,
  });
}

// After the update, migrated users and users who chose Gothic themselves
// can't be told apart, so this can't be undone selectively.
module.exports = { up, irreversible: true };
