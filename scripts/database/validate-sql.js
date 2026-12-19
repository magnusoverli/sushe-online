const { initializeControl } = require('../../services/recovery/control-store');
const { withFreshSchema } = require('./scratch');
const { runtimeCalls } = require('./sql-calls');
const { queryVariants } = require('./sql-variants');
const dynamicBaseline = require('./dynamic-sql.json');

function checkCoverage(dynamic, baseline = dynamicBaseline) {
  const grouped = Object.groupBy(dynamic, (call) => call.file);
  const issues = [];
  for (const file of new Set([
    ...Object.keys(grouped),
    ...Object.keys(baseline),
  ])) {
    const lines = (grouped[file] ?? []).map((call) => call.line);
    if (lines.length !== (baseline[file] ?? 0))
      issues.push(
        `${file}: expected ${baseline[file] ?? 0} dynamic calls, found ${lines.length} (lines ${lines.join(', ')}). Review variant tests and dynamic-sql.json.`
      );
  }
  return issues;
}

async function prepare(client, { sql, count }, index) {
  // Extended mode rejects multi-statement input, including trailing commands.
  const name = `check_${index}`;
  await client.query({
    text: `PREPARE ${name} AS ${sql}`,
    queryMode: 'extended',
  });
  if (count === undefined) return;
  const { rows } = await client.query(
    'SELECT cardinality(parameter_types) AS arity FROM pg_prepared_statements WHERE name=$1',
    [name]
  );
  if (rows[0].arity !== count)
    throw new Error(`expected ${rows[0].arity} parameters, received ${count}`);
}

function scope(file) {
  if (
    [
      'services/recovery/control-store.js',
      'services/recovery/worker.js',
    ].includes(file)
  )
    return 'control';
  if (file === 'services/deployment/legacy-upgrade.js') return 'upgrade';
  return 'public';
}

async function validateStatements(client, calls) {
  const errors = [];
  const named = new Map();
  let current;
  for (const [index, call] of calls.entries()) {
    const schema = scope(call.file);
    if (call.statementName) {
      const key = `${schema}:${call.statementName}`;
      const previous = named.get(key);
      if (previous && previous.sql !== call.sql)
        errors.push(
          `${call.file}:${call.line} prepared statement '${call.statementName}' conflicts with ${previous.file}:${previous.line}`
        );
      named.set(key, call);
    }
    if (current !== schema) {
      await client.query(`SET search_path TO ${schema}`);
      current = schema;
    }
    try {
      await prepare(client, call, index);
    } catch (error) {
      errors.push(
        `${call.file}:${call.line} ${error.code ?? ''} ${error.message}`
      );
    }
  }
  return errors;
}

async function validate(pool) {
  const calls = runtimeCalls();
  const dynamic = calls.filter((call) => call.sql === undefined);
  const fixed = calls.filter((call) => call.sql !== undefined);
  const variants = await queryVariants();
  const errors = checkCoverage(dynamic);
  const client = await pool.connect();
  try {
    await client.query('CREATE SCHEMA control; SET search_path TO control');
    await initializeControl(client, 'scratch');
    await client.query(
      'CREATE SCHEMA upgrade; CREATE TABLE upgrade.upgrade_capacity(line text)'
    );
    await client.query('SET default_transaction_read_only = on');
    errors.push(...(await validateStatements(client, [...fixed, ...variants])));
  } finally {
    client.release(true);
  }
  console.log(
    `PostgreSQL checked ${fixed.length} static SQL calls and ${variants.length} generated variants; ${dynamic.length} dynamic calls and adapters tracked separately.`
  );
  console.log(
    'Dynamic calls and adapters:',
    dynamic.map((c) => `${c.file}:${c.line}`).join(', ')
  );
  if (errors.length) throw new Error(errors.join('\n'));
}

if (require.main === module)
  withFreshSchema(validate).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
module.exports = { checkCoverage, validateStatements };
