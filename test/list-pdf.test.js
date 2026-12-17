const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { jsPDF } = require('jspdf');
const { contrastRatio } = require('../utils/color-utils.js');

// Record visible text and its location while still exercising real font
// metrics, image handling, page creation and PDF serialization.
async function render(albums, options = {}, deps = {}) {
  const { createListPDF } =
    await import('../src/js/modules/list-pdf/document.js');
  const doc = deps.doc ?? new jsPDF({ unit: 'pt', putOnlyUsedFonts: true });
  const runs = [];
  const write = doc.text.bind(doc);
  doc.text = (value, x, y, style) => {
    const width = doc.getTextWidth(value);
    runs.push({
      value,
      x,
      y,
      width,
      page: doc.getNumberOfPages(),
      color: doc.getTextColor(),
    });
    return write(value, x, y, style);
  };
  await createListPDF(
    {
      name: 'Albums of the Year',
      year: 2024,
      username: 'listener',
      isMain: true,
      albums,
      ...options,
    },
    {
      doc,
      loadFont: (url) => readFile(url, 'latin1'),
      now: new Date(2026, 11, 17),
      ...deps,
    }
  );
  return { doc, runs, values: runs.map((run) => run.value) };
}

function albums(count) {
  return Array.from({ length: count }, (_, i) => ({
    album: `Title ${i + 1}`,
    artist: 'Artist',
  }));
}

for (const [kind, options] of [
  ['main', { isMain: true }],
  ['secondary', { isMain: false }],
  [
    'aggregate',
    { isMain: false, isAggregate: true, participantCount: 2, username: null },
  ],
]) {
  test(`${kind} print PDFs preserve Graphite layout and use dark text on bare paper`, async () => {
    const records = albums(11);
    Object.assign(records[0], {
      album: 'She Reaches Out to She Reaches Out to She',
      release_date: '2023-09-29',
      country: 'Norway',
      genre_1: 'Metal',
      genre_2: 'Rock',
      is_disqualified: true,
      disqualification_reason: 'Outside eligibility',
    });
    records[1].release_date = '2024-06';
    records[1].rank = 1;
    const dark = await render(records, options);
    const light = await render(records, { ...options, theme: 'light' });
    const layout = ({ runs }) =>
      runs.map(({ value, page, x, y, width }) => [value, page, x, y, width]);
    assert.deepEqual(layout(light), layout(dark));
    assert.equal(light.doc.getNumberOfPages(), 2);
    // Only the small artwork placeholders should have a fill in print.
    const rects = (doc) => doc.output().match(/ re\n[^\n]+/g);
    assert.equal(rects(dark.doc).length, records.length + 4);
    assert.deepEqual(
      rects(light.doc),
      records.map(() => ' re\nB')
    );
    const color = (value) =>
      light.runs.find((run) => run.value === value).color;
    assert.notEqual(color('29 Sep 2023'), color('Jun 2024'));
    assert.notEqual(color('DISQUALIFIED'), color('Outside eligibility'));
    for (const run of light.runs) {
      assert.ok(
        contrastRatio(run.color, '#ffffff') >= 6,
        `${run.value} too pale for print: ${run.color}`
      );
    }
  });
}

test('ranked exports keep ten rows per full page and the same spacing on a short last page', async () => {
  const { doc, runs, values } = await render(albums(24));
  assert.equal(doc.getNumberOfPages(), 3);
  const titles = runs.filter((run) => run.value.startsWith('Title '));
  assert.deepEqual(
    titles.map((run) => run.page),
    albums(24).map((_, i) => Math.floor(i / 10) + 1)
  );
  assert.equal(titles[10].y, titles[20].y);
  assert.equal(titles[13].y, titles[23].y);
  assert.deepEqual(
    values.filter((v) => /^\d{2}$/.test(v)),
    albums(24).map((_, i) => String(i + 1).padStart(2, '0'))
  );
  assert.ok(values.includes('MAIN LIST'));
  assert.ok(values.includes('24 ALBUMS'));
  assert.ok(values.includes('@listener'));
  assert.ok(values.includes('03 / 03'));
  assert.equal(values.filter((v) => v === '17 Dec 2026').length, 3);
  const pdf = doc.output();
  assert.match(pdf, /\/FontFile2/);
  assert.match(pdf, /\/ToUnicode/);
});

test('aggregate lists show tied ranks and the contributing list count without a main-list label', async () => {
  const { values } = await render(
    albums(3).map((album, i) => ({ ...album, rank: [1, 1, 3][i] })),
    { isMain: false, isAggregate: true, participantCount: 2, username: null }
  );
  assert.ok(values.includes('2 LISTS'));
  assert.ok(values.includes('RANK'));
  assert.deepEqual(
    values.filter((value) => /^\d{2}$/.test(value)),
    ['01', '01', '03']
  );
  assert.ok(!values.includes('MAIN LIST'));
});

test('unranked lists keep the same page limit without rank, main or missing year labels', async () => {
  const { doc, values } = await render(albums(20), {
    isMain: false,
    year: null,
  });
  assert.equal(doc.getNumberOfPages(), 2);
  assert.equal(values.filter((v) => v === 'ALBUM / ARTIST').length, 2);
  assert.ok(!values.some((v) => /^(RANK|MAIN LIST|2024|\d\d)$/.test(v)));
});

test('empty exports still have a single page and no fabricated account', async () => {
  const { doc, values } = await render([], { username: null });
  assert.equal(doc.getNumberOfPages(), 1);
  assert.ok(values.includes('0 ALBUMS'));
  assert.ok(!values.some((v) => v.startsWith('@')));
});

test('fallback glyphs preserve their Unicode text and do not stretch subsequent rows', async (t) => {
  const original = globalThis.document;
  t.after(() => {
    if (original) globalThis.document = original;
    else delete globalThis.document;
  });
  const doc = new jsPDF({ unit: 'pt' });
  // Stub only the browser's bitmap drawing; inspect the real PDF text state.
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        measureText: () => ({ width: 180 }),
        fillText() {},
      }),
    }),
  };
  t.mock.method(doc, 'addImage', () => doc);
  const { values } = await render(
    [{ album: '日本語' }, { album: 'Next row' }],
    {},
    { doc }
  );
  const pdf = doc.output();
  assert.ok(values.includes('Next row'));
  const span = pdf.split('/ActualText <FEFF65e5672c8a9e>')[1]?.split('EMC')[0];
  assert.ok(span);
  assert.match(span, /\bq\b[\s\S]* Tz\b[\s\S]*\bQ\b/);
});

test('release dates preserve precision and highlight other years; disqualifications show optional reasons', async () => {
  const { runs, values } = await render([
    {
      album: 'Øresund',
      artist: 'Björk',
      release_date: '2023-09-29',
      is_disqualified: true,
      disqualification_reason: 'Outside eligibility',
    },
    { release_date: '2024-06', is_disqualified: true },
    { release_date: '2024', disqualification_reason: 'Do not print' },
    { release_date: '29/02/2024' },
  ]);
  assert.equal(values.filter((v) => v === 'DISQUALIFIED').length, 2);
  assert.ok(values.includes('Outside eligibility'));
  assert.ok(!values.includes('Do not print'));
  for (const value of [
    'Øresund',
    'Björk',
    '29 Sep 2023',
    'Jun 2024',
    '29 Feb 2024',
  ])
    assert.ok(values.includes(value));
  const color = (value) => runs.find((run) => run.value === value).color;
  assert.notEqual(color('29 Sep 2023'), color('Jun 2024'));
});

test('long fields fit the row, broken covers get a monogram and private fields stay out', async () => {
  const { runs, values } = await render(
    [
      {
        album: 'She Reaches Out to She Reaches Out to She',
        artist: 'Artist '.repeat(60),
        comments: 'Private',
        comments_2: 'Secret',
        points: 123456,
        is_disqualified: true,
        disqualification_reason: 'Reason '.repeat(100),
      },
    ],
    {},
    {
      loadCover: async () => {
        throw new Error('Broken image');
      },
    }
  );
  assert.ok(values.includes('S'));
  assert.ok(!values.some((v) => /Private|Secret|123456/.test(v)));
  const lines = runs.filter((run) => run.value.includes('Reaches'));
  assert.equal(lines.length, 2);
  assert.ok(lines[0].y < lines[1].y);
  for (const run of runs.filter((run) =>
    /Reaches|Artist|Reason/.test(run.value)
  )) {
    assert.ok(run.x + run.width <= (run.value.includes('Reason') ? 562 : 332));
    assert.ok(run.y > 134 && run.y < 199);
  }
});
