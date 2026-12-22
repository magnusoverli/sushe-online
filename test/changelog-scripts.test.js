const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const previous = {
  date: '2026-05-01',
  category: 'fix',
  description: 'Fixed album covers',
  hash: 'abcdef1',
};
const commitHash = 'abc1234';
const candidate = `${commitHash}|2026-05-02|Add album search`;
const fullMessage = 'Add album search\n\nSearch by title.';

// Exercise the CLI entry points with in-memory files and no Git or network calls.
async function runScript(script, options = {}) {
  const {
    args = [],
    existing = [],
    commits = '',
    response = [],
    markdown,
    expectedStatus = 0,
  } = options;
  let status = 0;
  const errors = [];
  const writes = [];
  const logs = [];
  const prompts = [];
  const modules = {
    path,
    readline: {},
    fs: {
      existsSync: () => true,
      readFileSync: (file) =>
        file.endsWith('.md') ? markdown : JSON.stringify(existing),
      writeFileSync: (file, data) => writes.push([path.basename(file), data]),
    },
    child_process: {
      execSync(command) {
        if (command.startsWith('git cat-file')) return '';
        if (command === 'git rev-parse HEAD') return commitHash;
        if (command.startsWith('git diff-tree')) return 'src/js/app.js';
        if (command.startsWith('git log --format="%B"')) return fullMessage;
        if (command.startsWith('git log --format="%H')) return commits;
        assert.fail(command);
      },
    },
    '@anthropic-ai/sdk': {
      Anthropic: class {
        messages = {
          create({ messages }) {
            prompts.push(messages[0].content);
            return { content: [{ text: JSON.stringify(response) }] };
          },
        };
      },
    },
  };
  const source = readFileSync(
    path.join(__dirname, '..', 'scripts', script),
    'utf8'
  );
  await vm.runInNewContext(source, {
    Date,
    __dirname: '/fixture/scripts',
    require: (name) => modules[name],
    process: {
      argv: ['node', script, ...args],
      env: { ANTHROPIC_API_KEY: 'fixture' },
      exit(code) {
        status = code;
      },
    },
    console: {
      log: (message) => logs.push(message),
      error: (...messages) => errors.push(messages.join(' ')),
    },
  });
  assert.equal(status, expectedStatus, errors.join(' '));
  if (expectedStatus === 0) assert.deepEqual(errors, []);
  return { writes, logs, prompts, errors };
}

for (const [commits, message] of [
  ['', 'No new commits, nothing else to do'],
  ['abcdef1|2026-05-01|Fix covers', 'No new user-facing commits found'],
  [candidate, 'No user-facing changes in this push'],
]) {
  test(`CI changelog cleans duplicates only when needed: ${message}`, async () => {
    const existing = [
      previous,
      { ...previous, hash: previous.hash.toUpperCase() },
    ];
    const run = (overrides) =>
      runScript('ci-changelog.js', { commits, existing, ...overrides });
    const result = await run();
    assert.equal(result.logs.at(-1), message);
    assert.deepEqual(result.writes, [
      ['changelog.json', JSON.stringify([previous], null, 2) + '\n'],
    ]);
    assert.deepEqual((await run({ args: ['--dry-run'] })).writes, []);
    assert.deepEqual((await run({ existing: [previous] })).writes, []);
  });
}

test('CI filters formatter commits and keeps the original commit metadata', async () => {
  const entry = {
    date: '2026-05-02',
    category: 'feature',
    description: 'Added album search',
    hash: commitHash,
  };
  const { prompts, writes } = await runScript('ci-changelog.js', {
    existing: [previous, previous],
    commits: [
      'abc1231|2026-05-02|Format with Prettier',
      'abc1232|2026-05-02|Fix PRETTIER warnings',
      'abc1233|2026-05-02|Fix ESLint checks',
      candidate,
    ].join('\n'),
    response: [entry],
  });
  assert.equal(prompts.length, 1);
  assert.doesNotMatch(prompts[0], /ESLint|Prettier/i);
  assert.ok(
    prompts[0].includes(
      `1. [${entry.date}] [hash:${entry.hash}] "Add album search"`
    )
  );
  const expected = [{ ...entry, commitMessage: fullMessage }, previous];
  assert.deepEqual(writes, [
    ['changelog.json', JSON.stringify(expected, null, 2) + '\n'],
  ]);
});

test('manual changelog entries stop at blank lines and section headings', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-05-02') });
  const section = '## Recent Updates\n### 2026-05-02\n- Existing entry\n';
  for (const boundary of [
    '### 2026-05-01',
    '## Older updates',
    '\nMore notes',
  ]) {
    const { writes } = await runScript('update-changelog.js', {
      args: ['docs', 'Updated setup'],
      markdown: section + boundary,
    });
    assert.deepEqual(writes, [
      ['CHANGELOG.md', section + '- **Updated setup**\n' + boundary],
    ]);
  }
});

test('--git uses the supplied category and description in the changelog', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-05-02') });
  const { writes } = await runScript('update-changelog.js', {
    args: ['--git', 'fix: Restore album details'],
    markdown: '## Recent Updates\n',
  });
  assert.deepEqual(writes[0], [
    'CHANGELOG.md',
    '## Recent Updates\n\n### 2026-05-02\n- **Restore album details**\n\n',
  ]);
  assert.equal(writes[1][0], 'changelog.json');
  assert.deepEqual(JSON.parse(writes[1][1]), [
    {
      date: '2026-05-02',
      category: 'fix',
      description: 'Restore album details',
      hash: commitHash,
      commitMessage: fullMessage,
    },
  ]);
});

test('--git without a message fails without updating either changelog', async () => {
  const { writes, errors } = await runScript('update-changelog.js', {
    args: ['--git'],
    markdown: '## Recent Updates\n',
    expectedStatus: 1,
  });
  assert.match(errors[0], /Could not parse git commit message/);
  assert.deepEqual(writes, []);
});
