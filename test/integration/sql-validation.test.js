const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { validateStatements } = require('../../scripts/database/validate-sql');

test('PREPARE catches column and bind errors without executing writes', async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('CREATE TEMP TABLE probe(id integer)');
    const errors = await validateStatements(
      client,
      [
        'INSERT INTO probe VALUES (1)',
        'INSERT INTO admin_events(event_data) VALUES ($1)',
        'SELECT $1::int',
        'SELECT 1; INSERT INTO probe VALUES (2)',
      ].map((sql, i) => ({ file: 'fixture.js', line: i + 1, sql, count: 0 }))
    );
    assert.equal(errors.length, 3);
    assert.match(errors[0], /fixture.js:2 42703/);
    assert.match(errors[1], /expected 1 parameters/);
    assert.match(errors[2], /42601/);
    assert.equal((await client.query('SELECT * FROM probe')).rowCount, 0);
  } finally {
    await client.end();
  }
});
