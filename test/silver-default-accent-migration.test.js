const { describe, it, mock } = require('node:test');
const assert = require('node:assert');
const migration = require('../db/migrations/migrations/092_silver_default_accent');

describe('092 silver default accent migration', () => {
  it('changes the column default and moves only exact previous-default users', async () => {
    const client = { query: mock.fn(async () => ({ rows: [], rowCount: 3 })) };

    await migration.up(client);

    const [alter, update] = client.query.mock.calls.map((c) => c.arguments);
    assert.match(
      alter[0],
      /ALTER TABLE users ALTER COLUMN accent_color SET DEFAULT '#c0d0e0'/
    );
    assert.match(update[0], /UPDATE users SET accent_color = \$1/);
    assert.match(update[0], /WHERE lower\(accent_color\) = \$2/);
    assert.deepStrictEqual(update[1], ['#c0d0e0', '#dc2626']);
  });

  it('is irreversible', () => {
    assert.strictEqual(migration.irreversible, true);
  });
});
