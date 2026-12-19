const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractCalls } = require('../scripts/database/sql-calls');
const {
  checkCoverage,
  validateStatements,
} = require('../scripts/database/validate-sql');

test('extracts raw, prepared and local query calls without evaluating dynamic expressions', () => {
  const calls = extractCalls(
    `
    const columns = 'id';
    const sql = \`SELECT \${columns} FROM lists WHERE user_id=$1\`;
    db.raw(sql, [userId]);
    client.query({text: 'SELECT 1', values: []});
    query(\`SELECT * FROM \${table()}\`, args);
    client.query('BEGIN');
    client.query('SELECT $1', [...values]);
  `,
    'fixture.js'
  );
  assert.deepEqual(
    calls.map((c) => [c.line, c.sql, c.count]),
    [
      [4, 'SELECT id FROM lists WHERE user_id=$1', 1],
      [5, 'SELECT 1', 0],
      [6, undefined, undefined],
      [8, 'SELECT $1', undefined],
    ]
  );
  assert.match(checkCoverage([calls[2]], {})[0], /fixture.js.*lines 6/);
  assert.deepEqual(checkCoverage([calls[2]], { 'fixture.js': 1 }), []);
});

test('different statements cannot reuse the same pg name through adapters', async () => {
  const calls = extractCalls(
    `
    executeQuery(client, 'SELECT 1', params, {name:'shared'});
    db.raw('SELECT 2', params, {name:'shared'});
  `,
    'fixture.js'
  );
  const errors = await validateStatements({ query: async () => {} }, calls);
  assert.match(errors[0], /shared.*conflicts with fixture.js:2/);
});
