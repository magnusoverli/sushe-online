const { getCallSites } = require('node:util');
const { resolve } = require('node:path');

// Only these pass-through calls delegate SQL assembled at another call site.
// Match the whole expression so adding SQL here requires its own scenario.
const adapters = {
  'db/postgres.js': [
    'this.pool.query(text, params)',
    'this.pool.query({ name, text }, params)',
  ],
  'db/repositories/album-service-mappings-repository.js': [
    'db.raw(sql, params, options)',
    'db.query(sql, params)',
  ],
  'services/admin-events.js': [
    'queryable.query(sql, params)',
    'queryable.raw(sql, params, opts)',
  ],
  'services/aggregate-list.js': ['client.query(sql, params)'],
  'services/album-canonical.js': [
    'client.query(sql, params)',
    'dbStore.raw(sql, params, options)',
  ],
  'services/catalog-cleanup.js': ['db.raw(sql, params)'],
  'services/duplicate-service.js': ['db.raw(sql, params)'],
  'services/list/fetchers.js': [
    "client.query( prepareSingle ? { name: 'list-saved-item-full', text: sql } : sql, params )",
  ],
  'services/year-lock-service.js': ['queryable.query(sql, params)'],
};

function classifyCalls(dynamic, allowed = adapters) {
  const builders = [];
  const issues = [];
  const remaining = new Set(
    Object.entries(allowed).flatMap(([file, expressions]) =>
      expressions.map((expression) => `${file}: ${expression}`)
    )
  );
  for (const call of dynamic) {
    if (!remaining.delete(`${call.file}: ${call.expression}`))
      builders.push(call);
  }
  for (const entry of remaining) issues.push(`Stale SQL adapter: ${entry}`);
  return { builders, issues };
}

function position(file, line, column) {
  return `${file}:${line}:${column}`;
}

function createRecorder(builders) {
  const sites = new Map(
    builders.map((call) => [
      position(resolve(call.file), call.line, call.column),
      call,
    ])
  );
  const captured = new Map();

  // Trace from the fake pg boundary back through any synchronous adapters.
  // Keep statement text and arity only; never retain bound values.
  function record(query, params, options) {
    for (const frame of getCallSites()) {
      const site = sites.get(
        position(frame.scriptName, frame.lineNumber, frame.columnNumber)
      );
      if (!site) continue;
      const sql = query.text ?? query;
      const count = (params ?? query.values ?? []).length;
      const statementName = query.name ?? options?.name;
      if (!captured.has(site)) captured.set(site, new Map());
      const { file, line, column } = site;
      const key = JSON.stringify([sql, count, statementName]);
      captured
        .get(site)
        .set(key, { file, line, column, sql, count, statementName });
      return;
    }
  }

  function results() {
    const issues = builders
      .filter((call) => !captured.has(call))
      .map(
        (call) =>
          `${position(call.file, call.line, call.column)} missing dynamic SQL scenario: ${call.expression.slice(0, 80)}`
      );
    const variants = [...captured.values()].flatMap((group) => [
      ...group.values(),
    ]);
    return { issues, variants };
  }
  return { record, results };
}

module.exports = { classifyCalls, createRecorder };
