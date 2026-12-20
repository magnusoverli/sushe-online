const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync, spawnSync } = require('node:child_process');
const { planChecks } = require('../scripts/local-checks');
const { areas } = require('../scripts/check-plan');
const { listUnitTests, integrationTests } = require('../scripts/run-tests');

function plan(files, staged = false, deleted = []) {
  return planChecks({ files, deleted, range: ['--cached'] }, staged);
}

test('header change plus regression test runs only the relevant browser suites once', () => {
  const selected = plan([
    'src/styles/gothic/list-rail-handoff.css',
    'test/e2e/gothic-precision.spec.js',
  ]);
  assert.equal(selected.full, false);
  assert.deepEqual(selected.browser, [
    'test/e2e/gothic-precision.spec.js',
    'test/e2e/ui-coherence.spec.js',
  ]);
  assert.ok(selected.unit.includes('test/gothic-list-head.test.js'));
  assert.deepEqual(selected.integration, []);
  assert.ok(selected.tasks.flat().includes('build'));
});

test('each named suite exists and commit rules only select unit tests', () => {
  const units = listUnitTests();
  for (const area of areas) {
    for (const suite of area.unit)
      assert.ok(units.includes('test/' + suite + '.test.js'), suite);
    for (const suite of area.browser)
      assert.ok(fs.existsSync('test/e2e/' + suite + '.spec.js'), suite);
    for (const suite of area.integration || [])
      assert.ok(integrationTests.includes(suite), suite);
  }
});

test('commit checks stay local even for shared code, auth and database tests', () => {
  const selected = plan(
    [
      'middleware/auth.js',
      'test/year-locking.test.js',
      'test/e2e/extension-auth.spec.js',
    ],
    true
  );
  assert.equal(selected.needsDatabase, false);
  assert.deepEqual(
    selected.tasks.map((t) => t[0]),
    ['git', 'prettier', 'eslint', 'node']
  );
  assert.ok(selected.unit.includes('test/auth-middleware.test.js'));
  assert.ok(!selected.tasks.flat().includes('test/year-locking.test.js'));
});

test('combines reordering, mobile, and extension checks with no duplicate suites', () => {
  const extension = 'browser-extension/manifest.json';
  assert.equal(plan([extension]).needsDatabase, false);
  const combined = plan([
    extension,
    'src/js/modules/sorting.js',
    'src/js/modules/mobile-drawer.js',
  ]);
  assert.equal(combined.full, false);
  assert.equal(combined.needsDatabase, true);
  assert.ok(combined.browser.includes('test/e2e/extension-auth.spec.js'));
  assert.equal(
    combined.browser.filter((s) => s.endsWith('/main-list-ranks.spec.js'))
      .length,
    1
  );
  assert.ok(
    combined.tasks
      .flat()
      .includes('test/integration/list-write-efficiency.test.js')
  );
});

test('unknown or sensitive code, deleted code and dependencies select full PR validation', () => {
  for (const file of [
    'services/new.js',
    'middleware/auth.js',
    'package-lock.json',
    'src/js/app.js',
  ]) {
    const result = plan([file, 'src/styles/gothic/mobile.css']);
    assert.ok(result.full);
    assert.ok(result.tasks.flat().includes('scripts/run-tests.js'));
    assert.deepEqual(result.tasks.at(-1), [
      'playwright',
      'test',
      '--reporter=list',
    ]);
  }
  const removed = plan([], false, ['db/migrations/removed.js']);
  assert.ok(removed.full);
  assert.ok(removed.tasks.flat().includes('validate:sql'));
  assert.ok(removed.tasks.flat().includes('db:check-types'));
});

test('combines sidebar and album changes without selecting extension tests', () => {
  const selected = plan([
    'src/styles/app/sidebar.css',
    'src/styles/gothic/aoty.css',
    'src/js/modules/manual-album-cover.js',
  ]);
  assert.equal(selected.full, false);
  assert.ok(selected.browser.includes('test/e2e/sidebar-density.spec.js'));
  assert.ok(selected.browser.includes('test/e2e/aoty-menu.spec.js'));
  assert.ok(selected.browser.includes('test/e2e/add-album-modal.spec.js'));
  assert.ok(!selected.browser.includes('test/e2e/extension-auth.spec.js'));
});

test('documentation needs only whitespace and formatting checks', () => {
  const docs = plan(['README.md'], false, ['old.md']);
  assert.deepEqual(
    docs.tasks.map((t) => t[0]),
    ['git', 'prettier']
  );
  assert.equal(docs.needsDatabase, false);
});

test('preview uses staged paths or branch changes, detects partial staging and includes both sides of a rename', (t) => {
  // The slim app image runs unit tests but has no Git executable.
  if (spawnSync('git', ['--version']).error?.code === 'ENOENT')
    return t.skip('Git is unavailable');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'local-checks-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env };
  for (const key of Object.keys(env))
    if (key.startsWith('GIT_')) delete env[key];
  const run = (command, ...args) =>
    execFileSync(command, args, { cwd, env, encoding: 'utf8', stdio: 'pipe' });
  const git = (...args) => run('git', ...args);
  const preview = (...args) =>
    run(
      process.execPath,
      require.resolve('../scripts/local-checks'),
      'plan',
      ...args
    );
  git('init', '-q');
  git('config', 'core.hooksPath', path.join(cwd, 'no-hooks'));
  fs.writeFileSync(path.join(cwd, 'old.js'), '');
  git('add', 'old.js');
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.org',
    '-c',
    'commit.gpgSign=false',
    'commit',
    '-qm',
    'initial'
  );
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('mv', 'old.js', 'new file.md');
  fs.writeFileSync(path.join(cwd, 'extra.js'), '');
  assert.match(preview(), /extra\.js/);
  const staged = preview('--staged');
  assert.match(staged, /old\.js/);
  assert.match(staged, /new file\.md/);
  assert.doesNotMatch(staged, /extra\.js/);
  fs.writeFileSync(path.join(cwd, 'new file.md'), 'unstaged');
  assert.throws(() => preview('--staged'), /overlap/);
});
