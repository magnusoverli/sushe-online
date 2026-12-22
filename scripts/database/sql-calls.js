const { parse } = require('acorn');
const { readdirSync, readFileSync } = require('node:fs');
const { join, posix, sep } = require('node:path');
const { USER_SELECT_COLUMNS } = require('../../db/schema/users');

const roots = ['db', 'services', 'routes', 'middleware', 'utils', 'config'];
const EXPRESS_MODULE = Symbol('express');
const utility =
  /^\s*(?:BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|SET|SHOW|LISTEN|GRANT|REVOKE|CREATE|ALTER|DROP|REASSIGN|COPY)\b/i;

function literal(node, bindings) {
  if (node?.type === 'Literal' && typeof node.value === 'string')
    return node.value;
  if (node?.type === 'Identifier') {
    const value = bindings.get(node.name);
    return typeof value === 'string' ? value : undefined;
  }
  if (node?.type !== 'TemplateLiteral') return;
  let sql = node.quasis[0].value.cooked;
  for (const [index, expression] of node.expressions.entries()) {
    const value = literal(expression, bindings);
    if (value === undefined) return;
    sql += value + node.quasis[index + 1].value.cooked;
  }
  return sql;
}

function constantBinding(init, bindings) {
  if (
    init?.type === 'CallExpression' &&
    init.callee.name === 'require' &&
    init.arguments[0]?.value === 'express'
  )
    return EXPRESS_MODULE;
  return literal(init, bindings);
}

function property(object, key) {
  return object?.properties?.find((p) => (p.key?.name ?? p.key?.value) === key)
    ?.value;
}

function describeCall(node, file, bindings) {
  const { callee, arguments: args } = node;
  const name =
    callee.type === 'MemberExpression'
      ? callee.computed
        ? callee.property.value
        : callee.property.name
      : callee.name;
  const adapter = ['executeQuery', 'executeQueryable'].includes(name);
  if (!adapter && !['query', 'raw'].includes(name)) return;
  // Express's raw body parser shares its method name with database clients.
  if (name === 'raw' && bindings.get(callee.object?.name) === EXPRESS_MODULE)
    return;
  let [text, values, options] = adapter ? args.slice(1) : args;
  if (text?.type === 'ObjectExpression') {
    options = text;
    values ??= property(options, 'values');
    text = property(options, 'text');
  }
  const sql = literal(text, bindings);
  const prefix = sql ?? text?.quasis?.[0].value.cooked;
  if (utility.test(prefix)) return;
  const count = !values
    ? 0
    : values.type === 'ArrayExpression' &&
        !values.elements.some((e) => e?.type === 'SpreadElement')
      ? values.elements.length
      : undefined;
  const statementName = literal(property(options, 'name'), bindings);
  // Node's call site points at the method name (or the bare function).
  const { line, column } = (callee.property ?? callee).loc.start;
  return { file, line, column: column + 1, sql, count, statementName };
}

function extractCalls(code, file) {
  const calls = [];
  const tree = parse(code, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    locations: true,
  });
  function visit(node, bindings) {
    if (!node?.type) return;
    if (
      node.type === 'BlockStatement' ||
      node.type === 'FunctionExpression' ||
      node.type === 'FunctionDeclaration' ||
      node.type === 'ArrowFunctionExpression'
    ) {
      bindings = new Map(bindings);
      for (const param of node.params ?? []) bindings.delete(param.name);
    }
    if (node.type === 'VariableDeclaration') {
      for (const { id, init } of node.declarations) {
        if (id.type === 'Identifier')
          bindings.set(
            id.name,
            node.kind === 'const' ? constantBinding(init, bindings) : undefined
          );
      }
    }
    if (node.type === 'CallExpression') {
      const call = describeCall(node, file, bindings);
      if (call) {
        if (call.sql === undefined || call.count === undefined)
          call.expression = code
            .slice(node.start, node.end)
            .replace(/\s+/g, ' ');
        calls.push(call);
      }
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child))
        for (const entry of child) visit(entry, bindings);
      else visit(child, bindings);
    }
  }
  const bindings = new Map();
  if (file === 'db/repositories/users-repository.js')
    bindings.set('USER_SELECT_COLUMNS', USER_SELECT_COLUMNS);
  visit(tree, bindings);
  return calls;
}

function runtimeCalls() {
  const files = ['index.js'];
  for (const root of roots) {
    for (const name of readdirSync(root, { recursive: true })) {
      if (!/\.(?:m?js|cjs)$/.test(name) || name.startsWith(`migrations${sep}`))
        continue;
      files.push(posix.join(root, name.split(sep).join('/')));
    }
  }
  return files
    .sort()
    .flatMap((file) =>
      extractCalls(readFileSync(join(process.cwd(), file), 'utf8'), file)
    );
}

module.exports = { extractCalls, runtimeCalls };
