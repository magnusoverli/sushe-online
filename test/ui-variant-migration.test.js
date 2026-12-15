const { describe, it, mock } = require('node:test');
const assert = require('node:assert');
const migration = require('../db/migrations/migrations/093_add_ui_variant');

describe('093 add ui_variant migration', () => {
  it("adds the column with every user on 'classic'", async () => {
    const pool = { query: mock.fn(async () => ({ rows: [] })) };
    await migration.up(pool);
    const [sql] = pool.query.mock.calls[0].arguments;
    assert.match(sql, /ALTER TABLE users/);
    assert.match(
      sql,
      /ADD COLUMN IF NOT EXISTS ui_variant TEXT NOT NULL DEFAULT 'classic'/
    );
  });

  it('drops the column on rollback', async () => {
    const pool = { query: mock.fn(async () => ({ rows: [] })) };
    await migration.down(pool);
    assert.match(
      pool.query.mock.calls[0].arguments[0],
      /DROP COLUMN IF EXISTS ui_variant/
    );
  });
});
