// node scripts/db-benchmark [small|full|skewed] [local|interleaved] [concurrency] [runs per client]
process.env.LOG_LEVEL = 'error';
const { createHash } = require('node:crypto');
const { performance, monitorEventLoopDelay } = require('node:perf_hooks');
const { gzipSync } = require('node:zlib');
const { Pool, PgDatastore } = require('../../db/postgres');
const {
  createAlbumSearchService,
} = require('../../services/search/album-search-service');
const { createAlbumService } = require('../../services/album-service');
const {
  createCommunityListService,
} = require('../../services/community-list-service');
const { withFixture } = require('./fixture');
const { positiveInteger } = require('../../config/limits');

function workloads(db) {
  const { searchUserAlbums } = createAlbumSearchService({ db });
  const { checkSimilar } = createAlbumService({ db, broadcast: {} });
  const { getMainListSummaries } = createCommunityListService({ db });
  const search = (query, fields) => () =>
    searchUserAlbums({ userId: 'u1', query, fields });
  const input = { artist: 'Norð Lights', album: 'Winter Light 3' };
  return {
    common: search('Record'),
    rare: search('Winter'),
    multi: search('Norð Winter'),
    literal: search('50%_'),
    extended: search('Favourite', ['meta', 'notes', 'tracks']),
    community: () => getMainListSummaries('u1'),
    duplicate: () => checkSimilar(input),
    withId: () => checkSimilar({ ...input, album_id: 'a3' }),
  };
}

// One connection per simulated user. Count physical queries exactly once,
// including BEGIN/COMMIT and any retry performed by the real datastore.
function worker(config) {
  const pool = new Pool({ ...config, max: 1 });
  const queries = [];
  function instrument(target) {
    return async (sql, params) => {
      const query = { text: sql.text || sql, params, rows: 0 };
      queries.push(query);
      const result = await target.query(sql, params);
      query.rows = result.rowCount;
      return result;
    };
  }
  const db = new PgDatastore({
    query: instrument(pool),
    async connect() {
      const client = await pool.connect();
      return {
        query: instrument(client),
        release: (error) => client.release(error),
      };
    },
  });
  const tasks = workloads(db);
  async function run(name) {
    queries.length = 0;
    const start = performance.now();
    const result = await tasks[name]();
    const ms = performance.now() - start;
    return {
      ms,
      result,
      statements: queries.length,
      rows: queries.reduce((sum, q) => sum + q.rows, 0),
    };
  }
  return { pool, tasks, queries, run };
}

function timings(samples) {
  const sorted = samples.map((s) => s.ms).sort((a, b) => a - b);
  const percentile = (p) =>
    +sorted[Math.ceil(sorted.length * p) - 1].toFixed(2);
  return {
    samples: sorted.length,
    p50: percentile(0.5),
    p95: percentile(0.95),
  };
}

function payload(result) {
  const json = JSON.stringify(result);
  return {
    bytes: Buffer.byteLength(json),
    gzipBytes: gzipSync(json).length,
    digest: createHash('sha256').update(json).digest('hex').slice(0, 16),
  };
}

async function explain(pool, queries) {
  const plans = [];
  for (const { text, params } of queries) {
    if (!/^\s*SELECT\b/i.test(text)) continue;
    const { rows } = await pool.query(
      `EXPLAIN (ANALYZE, BUFFERS, WAL, FORMAT JSON) ${text}`,
      params
    );
    const { Plan: plan } = rows[0]['QUERY PLAN'][0];
    // Explain separately from timed calls. Keep predicates (and therefore
    // bound values) out of the report.
    const generic = params?.length
      ? await pool.query(`EXPLAIN (GENERIC_PLAN, FORMAT JSON) ${text}`)
      : null;
    plans.push({
      hits: plan['Shared Hit Blocks'],
      reads: plan['Shared Read Blocks'],
      wal: plan['WAL Bytes'],
      customNodes: planNodes(plan),
      genericNodes: generic && planNodes(generic.rows[0]['QUERY PLAN'][0].Plan),
    });
  }
  return plans;
}

function planNodes(plan) {
  return [
    plan['Index Name'] || plan['Node Type'],
    ...(plan.Plans || []).flatMap(planNodes),
  ];
}

async function measure(workers, name, runs, pool, label = name) {
  const batch = () => Promise.all(workers.map((w) => w.run(name)));
  const [first] = await batch();
  // PostgreSQL considers a generic plan after five custom executions.
  for (let i = 0; i < 5; i++) await batch();
  const delay = monitorEventLoopDelay({ resolution: 10 });
  delay.enable();
  const samples = [];
  for (let i = 0; i < runs; i++) samples.push(...(await batch()));
  delay.disable();
  const { statements, rows, result } = samples[0];
  const output = payload(result);
  const expected = JSON.stringify(result);
  if (
    [first, ...samples].some(
      (s) =>
        s.statements !== statements ||
        s.rows !== rows ||
        JSON.stringify(s.result) !== expected
    )
  ) {
    throw new Error(`Inconsistent output or query counts: ${name}`);
  }
  console.log(
    JSON.stringify({
      name: label,
      firstMs: +first.ms.toFixed(2),
      ...timings(samples),
      statements,
      rows,
      maxDelayMs: +(delay.max / 1e6).toFixed(2),
      ...output,
      plans: await explain(pool, workers[0].queries),
    })
  );
}

async function main() {
  const [fixture = 'small', layout = 'local', clients, count] =
    process.argv.slice(2);
  const concurrency = positiveInteger(clients, 1, 'concurrency', 16);
  const runs = positiveInteger(count, 30, 'runs', 1000);
  if (
    !['small', 'full', 'skewed'].includes(fixture) ||
    !['local', 'interleaved'].includes(layout)
  )
    throw new Error('Invalid benchmark options');
  await withFixture(fixture, layout, async (pool, config, metadata) => {
    console.log(JSON.stringify({ ...metadata, concurrency }));
    const workers = Array.from({ length: concurrency }, () => worker(config));
    try {
      for (const name of Object.keys(workers[0].tasks))
        await measure(workers, name, runs, pool);
      await pool.query('VACUUM (ANALYZE) list_items');
      await measure(workers, 'community', runs, pool, 'communityVacuumed');
      const { rows } = await workers[0].pool.query(
        'SELECT sum(generic_plans) AS generic, sum(custom_plans) AS custom FROM pg_prepared_statements'
      );
      console.log(JSON.stringify({ preparedExecutions: rows[0] }));
    } finally {
      await Promise.all(workers.map((w) => w.pool.end()));
    }
  });
}

main().catch((error) => {
  console.error('Benchmark failed:', error.message);
  process.exitCode = 1;
});
