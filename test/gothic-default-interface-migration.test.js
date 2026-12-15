const { describe, it, mock } = require('node:test');
const assert = require('node:assert');
const migration = require('../db/migrations/migrations/094_gothic_default_interface');

describe('094 Gothic default interface migration', () => {
  it('makes Gothic the column default and moves every user to it', async () => {
    const client = { query: mock.fn(async () => ({ rows: [], rowCount: 5 })) };

    await migration.up(client);

    const [alter, update] = client.query.mock.calls.map((c) => c.arguments);
    assert.match(
      alter[0],
      /ALTER TABLE users ALTER COLUMN ui_variant SET DEFAULT 'gothic'/
    );
    assert.match(update[0], /UPDATE users SET ui_variant = \$1/);
    assert.deepStrictEqual(update[1], ['gothic']);
  });

  it('is irreversible', () => {
    assert.strictEqual(migration.irreversible, true);
  });
});
