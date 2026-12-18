const { describe, it, before, mock } = require('node:test');
const assert = require('node:assert/strict');

let filterChoices, popoverBounds, createFieldService;
before(async () => {
  ({ filterChoices } =
    await import('../src/js/modules/album-field-editor/selection.js'));
  ({ popoverBounds } = await import('../src/js/modules/anchored-popover.js'));
  ({ createFieldService } =
    await import('../src/js/modules/album-field-editor/field-service.js'));
});

describe('album field popovers', () => {
  it('shows only matches, exact then prefix then substring, ignoring case and empty options', () => {
    const options = ['', 'Art Rock', 'Rock', 'Rock Opera', 'Shoegaze'];
    assert.deepEqual(filterChoices(options, ' RoCk '), [
      'Rock',
      'Rock Opera',
      'Art Rock',
    ]);
    assert.deepEqual(filterChoices(options, ''), options.slice(1));
    assert.deepEqual(filterChoices(options, 'xyz'), []);
  });

  it('aligns below, flips above, and shrinks on short screens without covering the cell', () => {
    const size = { width: 300, height: 400 };
    const viewport = { width: 1200, height: 720 };
    const bounds = (top) =>
      popoverBounds({ left: 1100, top, bottom: top + 40 }, size, viewport);
    assert.deepEqual(bounds(100), { left: 890, top: 144, height: 400 });
    assert.deepEqual(bounds(600), { left: 890, top: 196, height: 400 });
    assert.deepEqual(bounds(350), { left: 890, top: 10, height: 336 });
  });
});

function setup() {
  const album = {
    _id: 'item',
    album_id: 'album/a',
    country: 'Norway',
    comments: 'Original',
  };
  const deps = {
    findItem: mock.fn(() => album),
    apiCall: mock.fn(async () => {}),
    showToast: mock.fn(),
    handleLockedError: mock.fn(() => false),
    publishAlbum: mock.fn(),
    publishItem: mock.fn(),
    markUnsaved: mock.fn(),
  };
  const service = createFieldService(deps);
  return {
    ...deps,
    album,
    service,
    open: () => service.commentDraft('list', album, 'comments'),
  };
}

describe('album field saves', () => {
  it('validates country choices and saves a canonical value just once', async () => {
    const h = setup();
    const edit = () =>
      h.service.metadataSaver('list', h.album, 'country', ['Norway', 'Sweden']);
    await edit()('invalid');
    await edit()('norway');
    const save = edit();
    await save('  SWEDEN ');
    await save('Norway');
    assert.equal(h.apiCall.mock.callCount(), 1);
    assert.deepEqual(h.apiCall.mock.calls[0].arguments, [
      '/api/albums/album%2Fa/country',
      { method: 'PATCH', body: '{"country":"Sweden"}' },
    ]);
    assert.deepEqual(h.publishAlbum.mock.calls[0].arguments[1], {
      country: 'Sweden',
    });
  });

  it('keeps a late response from overwriting a newer genre choice', async () => {
    const h = setup();
    const first = Promise.withResolvers();
    h.apiCall.mock.mockImplementationOnce(() => first.promise);
    const edit = () =>
      h.service.metadataSaver('list', h.album, 'genre_1', ['Rock', 'Metal']);
    const pending = edit()('Rock');
    await edit()('Metal');
    first.resolve();
    await pending;
    assert.equal(h.publishAlbum.mock.callCount(), 1);
    assert.deepEqual(h.publishAlbum.mock.calls[0].arguments[1], {
      genre_1: 'Metal',
    });
  });

  it('retains conflicting drafts across a rebuild and never overwrites another device', async () => {
    const h = setup();
    const draft = h.open();
    draft.update('Local');
    h.album.comments = 'Remote';
    const reopened = h.service.commentDraft('list', { ...h.album }, 'comments');
    assert.equal(reopened.value, 'Local');
    assert.equal(await reopened.save(), false);
    assert.equal(h.apiCall.mock.callCount(), 0);
    assert.equal(h.open().value, 'Local');
    reopened.discard();
    assert.equal(h.open().value, 'Remote');
    assert.equal(h.markUnsaved.mock.calls.at(-1).arguments[1], false);
  });

  it('keeps the two comment drafts separate and publishes only the saved list item', async () => {
    const h = setup();
    const first = h.open();
    first.update('Unfinished');
    const second = h.service.commentDraft('list', h.album, 'comments_2');
    second.update('Additional notes');
    assert.equal(await second.save(), true);
    assert.equal(
      h.apiCall.mock.calls[0].arguments[0],
      '/api/lists/list/items/album%2Fa/comment2'
    );
    assert.deepEqual(h.publishItem.mock.calls[0].arguments, [
      'list',
      'item',
      { comments_2: 'Additional notes' },
    ]);
    assert.equal(h.publishAlbum.mock.callCount(), 0);
    assert.equal(h.open().value, 'Unfinished');
  });
});
