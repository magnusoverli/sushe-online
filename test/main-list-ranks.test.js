const { describe, it, before, mock } = require('node:test');
const assert = require('node:assert/strict');

let createMainListRanks;
before(async () => {
  ({ createMainListRanks } =
    await import('../src/js/modules/album-display/main-list-ranks.js'));
});

function setup() {
  const lists = {
    main: { _id: 'main', year: 2026, isMain: true },
    other: { _id: 'other', year: '2026' },
    extra: { _id: 'extra', year: 2026 },
    previous: { _id: 'previous', year: 2025 },
    plain: { _id: 'plain', year: null },
  };
  const apiCall = mock.fn();
  const onChange = mock.fn();
  const logger = { warn: mock.fn() };
  const ranks = createMainListRanks({
    getLists: () => lists,
    apiCall,
    onChange,
    logger,
  });
  return { lists, apiCall, onChange, logger, ...ranks };
}

const album = (album_id) => ({ album_id, artist: 'Identical', album: 'Title' });

describe('same-year main list ranks', () => {
  it('does not fetch for a main list, missing year, missing selection or unmatched year', () => {
    const h = setup();
    for (const id of ['main', 'plain', 'previous', 'absent', null]) {
      h.select(id);
      assert.equal(h.lookup('a'), null);
    }
    assert.equal(h.apiCall.mock.callCount(), 0);
  });

  it('reads the live order by album ID and follows in-place reorders and removal', () => {
    const h = setup();
    const order = [album('a'), album(null), album('b')];
    h.lists.main._data = order;
    h.select('other');
    assert.equal(h.lookup('b'), 3);
    assert.equal(h.lookup('c'), null);
    assert.equal(h.lookup(null), null);
    order.reverse();
    h.select('extra');
    assert.equal(h.lookup('b'), 1);
    order.shift();
    h.select('extra');
    assert.equal(h.lookup('b'), null);
    assert.equal(h.lookup('a'), 2);
    assert.equal(h.apiCall.mock.callCount(), 0);
  });

  it('shares a background read across lists without populating editable list data', async () => {
    const h = setup();
    const pending = Promise.withResolvers();
    h.apiCall.mock.mockImplementation(() => pending.promise);
    h.select('other');
    h.select('extra');
    pending.resolve([album('a'), album('b')]);
    await pending.promise;
    h.select('other');
    assert.deepEqual(
      h.apiCall.mock.calls.map((c) => c.arguments[0]),
      ['/api/lists/main?profile=ranks']
    );
    assert.equal(h.lookup('b'), 2);
    assert.equal(h.lists.main._data, undefined);
    assert.equal(h.onChange.mock.callCount(), 1);
  });

  it('ignores late responses after metadata refresh or navigation', async () => {
    const h = setup();
    const first = Promise.withResolvers();
    const second = Promise.withResolvers();
    h.apiCall.mock.mockImplementation(() => second.promise);
    h.apiCall.mock.mockImplementationOnce(() => first.promise);
    h.select('other');
    h.lists.main = { ...h.lists.main };
    h.select('other');
    second.resolve([album('b')]);
    await second.promise;
    first.resolve([album('a')]);
    await first.promise;
    assert.equal(h.lookup('a'), null);
    assert.equal(h.lookup('b'), 1);
    h.select('plain');
    assert.equal(h.lookup('b'), null);
  });

  it('a pending read cannot overwrite a newly loaded main list', async () => {
    const h = setup();
    const pending = Promise.withResolvers();
    h.apiCall.mock.mockImplementation(() => pending.promise);
    h.select('other');
    h.lists.main._data = [album('a'), album('b')];
    h.select('other');
    pending.resolve([album('b')]);
    await pending.promise;
    assert.equal(h.lookup('b'), 2);
  });

  it('drops stale ranks on a failed refresh and retries on the next selection', async () => {
    const h = setup();
    h.apiCall.mock.mockImplementation(async () => [album('a')]);
    h.select('other');
    await h.apiCall.mock.calls[0].result;
    assert.equal(h.lookup('a'), 1);
    h.lists.main = { ...h.lists.main };
    h.apiCall.mock.mockImplementationOnce(async () => {
      throw new Error('offline');
    });
    h.select('other');
    await assert.rejects(h.apiCall.mock.calls[1].result);
    assert.equal(h.lookup('a'), null);
    assert.equal(h.logger.warn.mock.callCount(), 1);
    h.select('other');
    await h.apiCall.mock.calls[2].result;
    assert.equal(h.lookup('a'), 1);
  });
});
