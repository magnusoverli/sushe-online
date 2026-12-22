const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractCalls } = require('../scripts/database/sql-calls');
const { readFileSync } = require('node:fs');
const {
  classifyCalls,
  createRecorder,
} = require('../scripts/database/sql-coverage');
const { validateStatements } = require('../scripts/database/validate-sql');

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
});

test('Express raw body parsers are not SQL calls, even next to real raw queries', () => {
  const calls = extractCalls(
    `
    const express = require('express');
    express.raw({ type: 'application/octet-stream', limit: CHUNK_BYTES });
    db.raw({ text: 'SELECT 1' });
    function load(express) {
      return express.raw(buildSql(), params);
    }
  `,
    'fixture.js'
  );
  assert.deepEqual(
    calls.map((call) => call.sql ?? call.expression),
    ['SELECT 1', 'express.raw(buildSql(), params)']
  );
});

test('a query replacing a forwarding adapter in the same file needs coverage', () => {
  const allowed = { 'fixture.js': ['client.query(sql, args)'] };
  const original = extractCalls('client.query(sql, args)', 'fixture.js');
  assert.deepEqual(classifyCalls(original, allowed), {
    issues: [],
    builders: [],
  });
  const replacement = extractCalls(
    'client.query(buildSql(), args)',
    'fixture.js'
  );
  const { issues, builders } = classifyCalls(replacement, allowed);
  assert.match(issues[0], /Stale SQL adapter/);
  assert.deepEqual(builders, replacement);
});

test('variants are attributed to individual sites and deduplicated without bound data', () => {
  const builders = extractCalls(
    readFileSync(__filename, 'utf8'),
    __filename
  ).filter((call) => call.sql === undefined);
  const { record, results } = createRecorder(builders);
  const db = { raw: record };
  function example(first, sql) {
    if (first) db.raw(sql, ['sensitive']);
    else db.raw(sql, []);
  }
  example(true, 'SELECT $1');
  example(true, 'SELECT $1');
  example(true, 'SELECT $1::text');
  assert.equal(results().issues.length, 1);
  assert.match(results().issues[0], /missing dynamic SQL scenario/);
  example(false, 'SELECT 1');
  const { issues, variants } = results();
  assert.deepEqual(issues, []);
  assert.deepEqual(
    variants.map((v) => v.count),
    [1, 1, 0]
  );
  assert.equal(JSON.stringify(variants).includes('sensitive'), false);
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
