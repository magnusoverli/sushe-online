const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { build } = require('vite');
const {
  projectChangelog,
  projectEmoji,
} = require('../scripts/browser-data.mjs');
const { default: config } = require('../vite.config.mjs');

test('changelog projection retains headers and detail text without the commit subject', () => {
  const header = {
    date: '2026-12-01',
    category: 'fix',
    description: 'Fix <cover> for Björk',
  };
  const details = '\n\n- A & B\n\n* Keep "quotes" 🎻\n';
  const entries = [
    { ...header, hash: 'abc', commitMessage: 'Summary\nwrap' + details },
    { ...header, commitMessage: 'Subject only' },
    { ...header, commitMessage: 'Empty body\n\n' },
    header,
  ];
  assert.deepEqual(projectChangelog(entries), [
    { ...header, commitMessage: details },
    header,
    { ...header, commitMessage: '\n\n' },
    header,
  ]);
  assert.equal(entries[0].hash, 'abc');
  assert.deepEqual(projectChangelog(null), []);
});

test('emoji projection preserves multiple aliases, explicit Unicode and fallback hexcodes', () => {
  const rows = [
    { label: 'Red heart', hexcode: '2764', unicode: '❤️', tags: ['love'] },
    {
      label: 'Thumbs up',
      hexcode: '1F44D',
      unicode: '👍',
      skins: [{ hexcode: '1F44D-1F3FD', label: 'Thumbs up: medium skin tone' }],
    },
  ];
  const aliases = {
    2764: 'red_heart',
    '1F44D': ['thumbs_up', '+1', 'thumbsup'],
    '1F44D-1F3FD': 'thumbsup_medium',
  };
  assert.deepEqual(projectEmoji(rows, aliases), [
    { label: 'Red heart', unicode: '❤️', tags: ['love'] },
    {
      label: 'Thumbs up',
      unicode: '👍',
      shortcode: ['thumbs_up', '+1', 'thumbsup'],
      skins: [
        {
          hexcode: '1F44D-1F3FD',
          label: 'Thumbs up: medium skin tone',
          shortcode: 'thumbsup_medium',
        },
      ],
    },
  ]);
  assert.equal(rows[0].hexcode, '2764');
});

async function buildModules(plugins) {
  const { output } = await build({
    plugins,
    root: path.resolve(__dirname, '..'),
    configFile: false,
    envFile: false,
    publicDir: false,
    logLevel: 'silent',
    build: {
      target: config.build.target,
      write: false,
      rolldownOptions: {
        input: {
          about: 'src/js/modules/about-modal.js',
          emoji: 'src/js/modules/emoji-data.js',
        },
        preserveEntrySignatures: 'strict',
      },
    },
  });

  const modules = {};
  for (const chunk of output.filter((file) => file.isEntry)) {
    const bytes = Buffer.from(chunk.code);
    const api = await import(
      'data:text/javascript;base64,' + bytes.toString('base64')
    );
    modules[chunk.name] = { api, size: bytes.length };
  }
  return modules;
}

function renderAbout(initAboutModal) {
  const original = global.document;
  const content = new global.EventTarget();
  const modal = { querySelector: () => content };
  const older = new global.EventTarget();
  older.remove = () => {};
  let remaining;
  const list = {
    insertAdjacentHTML: (_where, html) => {
      remaining = html;
    },
  };
  const elements = {
    aboutModal: modal,
    aboutShowMore: older,
    aboutChangelogList: list,
  };
  global.document = { getElementById: (id) => elements[id] };
  try {
    initAboutModal();
    older.dispatchEvent(new global.Event('click'));
    return [modal.innerHTML, remaining];
  } finally {
    if (original === undefined) delete global.document;
    else global.document = original;
  }
}

test('browser bundles retain the full About dialog and ordered suggestions for every emoji', async () => {
  const raw = await buildModules([]);
  const projected = await buildModules(config.plugins);
  assert.ok(projected.about.size < raw.about.size);
  assert.ok(projected.emoji.size < raw.emoji.size);

  const html = renderAbout(raw.about.api.initAboutModal);
  assert.match(html[0], /Show older/);
  assert.match(html[1], /data-detail/);
  assert.deepEqual(renderAbout(projected.about.api.initAboutModal), html);

  const { rows } = await import('../src/js/modules/emoji-catalog.mjs');
  const all = rows.flatMap((row) => [row, ...(row.skins || [])]);
  const queries = new Set(['', 'heart', '+1', 'skin tone', 'regional']);
  for (const row of all) if (row.group != null) queries.add(String(row.group));
  const seen = new Set();
  for (const query of queries) {
    const expected = raw.emoji.api.getEmojiSuggestions(query, Infinity);
    expected.forEach((entry) => seen.add(entry));
    assert.deepEqual(
      projected.emoji.api.getEmojiSuggestions(query, Infinity),
      expected
    );
  }
  assert.equal(seen.size, all.length);
});
