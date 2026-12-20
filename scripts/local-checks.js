const { execFileSync, spawnSync } = require('node:child_process');
const { createPlan } = require('./check-plan');
const { listUnitTests } = require('./run-tests');

function git(...args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
}

function paths(...args) {
  return git(...args)
    .split('\0')
    .filter(Boolean);
}

function changes(staged) {
  const range = staged
    ? ['--cached']
    : [git('merge-base', 'HEAD', 'origin/main').trim()];
  const diff = (filter) =>
    paths(
      'diff',
      '--name-only',
      '--no-renames',
      '-z',
      '--diff-filter=' + filter,
      ...range,
      '--'
    );
  if (diff('U').length)
    throw new Error('Resolve merge conflicts before running checks.');
  const files = diff('ACMT');
  const deleted = diff('D');
  if (staged) {
    const modified = new Set(paths('diff', '--name-only', '-z', '--'));
    const partial = files.filter((file) => modified.has(file));
    if (partial.length)
      throw new Error(
        'Staged and unstaged edits overlap. Separate them before checking: ' +
          partial.join(', ')
      );
  } else {
    files.push(...paths('ls-files', '--others', '--exclude-standard', '-z'));
  }
  return { range, files, deleted };
}

function qualityTasks(plan, files, range, staged) {
  const full = !staged && plan.fallback.length > 0;
  const tasks = [['git', 'diff', '--check', ...range, '--']];
  const run = (script) => tasks.push(['npm', 'run', script]);
  const existing = files.map((file) => './' + file);
  const js = existing.filter((file) => /\.[cm]?js$/.test(file));
  if (existing.length)
    tasks.push(['prettier', '--check', '--ignore-unknown', '--', ...existing]);
  if (full) {
    run('lint:strict');
    run('typecheck');
    if (plan.database) {
      run('validate:sql');
      run('db:check-types');
    }
  } else if (js.length)
    tasks.push(['eslint', '--max-warnings', '0', '--', ...js]);

  return { tasks, full };
}

function planChecks({ files, deleted, range }, staged) {
  const plan = createPlan(files, listUnitTests(), deleted);
  const { tasks, full } = qualityTasks(plan, files, range, staged);
  const web =
    full ||
    plan.browser.some((file) => file !== 'test/e2e/extension-auth.spec.js');
  if (!staged && web) tasks.push(['npm', 'run', 'build']);
  if (full) tasks.push(['node', 'scripts/run-tests.js']);
  else if (plan.unit.length) tasks.push(['node', '--test', ...plan.unit]);
  if (!staged) {
    if (!full && plan.integration.length)
      tasks.push([
        'node',
        '--test',
        '--test-concurrency=1',
        ...plan.integration,
      ]);
    if (full || plan.browser.length)
      tasks.push([
        'playwright',
        'test',
        '--reporter=list',
        ...(full ? [] : plan.browser),
      ]);
  }
  return {
    ...plan,
    full,
    tasks,
    needsDatabase: !staged && (web || plan.integration.length > 0),
  };
}

function execute([command, ...args]) {
  const env = { ...process.env, PLAYWRIGHT_SKIP_SERVER: '1' };
  // The full runner executes the browser phase separately in CI mode.
  if (args[0] === 'scripts/run-tests.js') env.CI = 'true';
  const result = spawnSync(command, args, { stdio: 'inherit', env });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(command + ' failed');
}

function main(mode, flags) {
  const preview = mode === 'plan';
  if (
    !['commit', 'pr', 'plan'].includes(mode) ||
    (flags.length &&
      !(preview && flags.length === 1 && flags[0] === '--staged'))
  )
    throw new Error('Use check:commit, check:pr or check:plan [--staged]');
  const staged = mode === 'commit' || flags.includes('--staged');
  const diff = changes(staged);
  if (!diff.files.length && !diff.deleted.length) {
    console.log(
      staged
        ? 'Nothing staged.'
        : 'No changes since the merge base with origin/main.'
    );
    return;
  }
  const plan = planChecks(diff, staged);
  console.log(
    staged ? 'Staged checks' : 'PR checks against origin/main',
    ...plan.reasons
  );
  if (plan.fallback.length)
    console.log('Full suite at PR time for', ...plan.fallback);
  for (const task of plan.tasks) console.log('>', task.join(' '));
  if (preview) return;
  if (plan.needsDatabase && !process.env.DATABASE_URL)
    throw new Error(
      'Set DATABASE_URL for the disposable test database and start the matching app (E2E_BASE_URL, default http://localhost:3000).'
    );
  for (const task of plan.tasks) execute(task);
}

if (require.main === module) {
  try {
    main(process.argv[2], process.argv.slice(3));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { changes, planChecks };
