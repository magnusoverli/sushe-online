const { test } = require('node:test');
const assert = require('node:assert/strict');
const { deploymentRoles } = require('../db/deployment-roles');

test('deployment rejects missing database identities before provisioning', () => {
  assert.throws(() => deploymentRoles({}), /DATABASE_URL is required/);
  assert.throws(
    () => deploymentRoles({ DATABASE_URL: 'postgres://localhost/db' }),
    /DATABASE_URL must specify a database role/
  );
});
