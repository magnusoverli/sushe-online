const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { createAotyActions } = require('../src/js/modules/aoty-actions.js');

const result = {
  year: 2025,
  revealed: true,
  data: {
    participantCount: 2,
    albums: [
      {
        rank: 1,
        artist: 'Band, "A"',
        album: '=A1',
        albumId: 'a',
        totalPoints: 48,
        voterCount: 2,
        averagePosition: 3,
        releaseDate: '2025-01-01',
        genre1: 'Metal',
        coverImage: '/api/albums/a/cover?size=thumb',
        voters: [{ username: 'private', position: 1 }],
      },
    ],
  },
};

function setup(overrides = {}) {
  const save = mock.fn();
  const showToast = mock.fn();
  const apiCall = mock.fn(async () => result);
  const actions = createAotyActions({
    apiCall,
    showToast,
    save,
    origin: 'https://example.org',
    ...overrides,
  });
  return { ...actions, apiCall, save, showToast };
}

test('cancelling the PDF theme skips loading results, fonts and notifications', async () => {
  const loadPDF = mock.fn();
  const { download, apiCall, showToast } = setup({
    chooseTheme: async () => null,
    loadPDF,
  });
  await download(2025, 'pdf');
  for (const fn of [apiCall, loadPDF, showToast])
    assert.equal(fn.mock.callCount(), 0);
});

test('AOTY PDFs use the chosen theme with the official rankings', async () => {
  const save = mock.fn();
  const createListPDF = mock.fn(async () => ({ save }));
  const { download } = setup({
    chooseTheme: async () => 'light',
    loadPDF: async () => ({ createListPDF }),
  });
  await download(2025, 'pdf');
  const [list] = createListPDF.mock.calls[0].arguments;
  assert.equal(list.theme, 'light');
  assert.equal(list.isAggregate, true);
  assert.equal(list.participantCount, 2);
  assert.equal(list.albums[0].rank, 1);
  assert.deepEqual(save.mock.calls[0].arguments, [
    'Album of the Year 2025.pdf',
  ]);
});

test('AOTY JSON exports aggregate metadata, rankings and totals without ballots', async () => {
  const { download, save, apiCall } = setup();
  await download(2025, 'json');
  assert.deepEqual(apiCall.mock.calls[0].arguments, [
    '/api/aggregate-list/2025',
  ]);
  const [file, name] = save.mock.calls[0].arguments;
  assert.equal(name, 'Album of the Year 2025.json');
  const { _metadata, albums } = JSON.parse(await file.text());
  assert.equal(_metadata.participant_count, 2);
  assert.equal(albums[0].rank, 1);
  assert.equal(albums[0].points, 48);
  assert.equal(albums[0].album, '=A1');
  assert.equal(albums[0].genre_1, 'Metal');
  assert.equal(albums[0].release_date, '2025-01-01');
  assert.equal(albums[0].cover_image_url, result.data.albums[0].coverImage);
  assert.ok(!('voters' in albums[0]));
});

test('AOTY CSV preserves quoted fields and neutralizes spreadsheet formulas', async () => {
  const { download, save } = setup();
  await download(2025, 'csv');
  const csv = await save.mock.calls[0].arguments[0].text();
  assert.match(csv, /points,voter_count,average_position/);
  assert.match(csv, /1,"Band, ""A""",'=A1,a,2025-01-01,,Metal,,48,2,3/);
  assert.doesNotMatch(csv, /private|\/cover/);
});

test('invalid targets, unrevealed years and malformed responses never produce downloads', async () => {
  const { download, apiCall, save, showToast } = setup();
  await download('../2025', 'csv');
  await download(2025, 'delete');
  assert.equal(apiCall.mock.callCount(), 0);
  for (const response of [
    { ...result, revealed: false },
    { ...result, year: 2024 },
    { revealed: true, data: {} },
  ]) {
    apiCall.mock.mockImplementationOnce(async () => response);
    await download(2025, 'json');
    assert.equal(showToast.mock.calls.at(-1).arguments[1], 'error');
  }
  assert.equal(save.mock.callCount(), 0);
});

test('copy link uses the standalone year URL and reports a blocked clipboard', async () => {
  const copy = mock.fn(async () => {
    throw new Error('denied');
  });
  const { copyLink, showToast, apiCall } = setup({ copy });
  await copyLink(2025);
  assert.equal(
    copy.mock.calls[0].arguments[0],
    'https://example.org/aggregate-list/2025'
  );
  assert.equal(showToast.mock.calls[0].arguments[1], 'error');
  assert.equal(apiCall.mock.callCount(), 0);
});
