// Redesign stage 2: the default accent becomes glacial silver.
// The accent setting only saves when a user changes it, so an exact
// '#dc2626' means the user never chose a colour. Move those users to the new
// default; anyone who picked a colour keeps it. Values are frozen here on
// purpose: a migration must not follow later changes to DEFAULT_ACCENT.
const logger = require('../../../utils/logger');

const PREVIOUS_DEFAULT = '#dc2626';
const NEW_DEFAULT = '#c0d0e0';

async function up(client) {
  await client.query(
    `ALTER TABLE users ALTER COLUMN accent_color SET DEFAULT '${NEW_DEFAULT}'`
  );
  const result = await client.query(
    'UPDATE users SET accent_color = $1 WHERE lower(accent_color) = $2',
    [NEW_DEFAULT, PREVIOUS_DEFAULT]
  );
  logger.info('Moved users on the previous default accent to silver', {
    migration: '092_silver_default_accent',
    users: result.rowCount,
  });
}

// After the update, migrated users and users who later pick red themselves
// can't be told apart, so this can't be undone selectively.
module.exports = { up, irreversible: true };
