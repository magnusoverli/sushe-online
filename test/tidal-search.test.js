const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
  buildTidalSearchUrl,
  readTidalSearchIds,
  withIncludedAttributes,
} = require('../utils/tidal-search');

describe('buildTidalSearchUrl', () => {
  it('puts the query in filter[query], not the path', () => {
    const url = new URL(
      buildTidalSearchUrl("Don't Panic / Coldplay", 'albums', 'NO')
    );
    assert.strictEqual(
      url.origin + url.pathname,
      'https://openapi.tidal.com/v2/searchResults'
    );
    assert.strictEqual(
      url.searchParams.get('filter[query]'),
      "Don't Panic / Coldplay"
    );
    assert.strictEqual(url.searchParams.get('countryCode'), 'NO');
    assert.strictEqual(url.searchParams.get('include'), 'albums');
  });
});

describe('readTidalSearchIds', () => {
  const body = (type, ids) => ({
    data: [{ relationships: { [type]: { data: ids.map((id) => ({ id })) } } }],
    included: ids
      .slice()
      .reverse()
      .map((id) => ({ id })),
  });

  it('keeps the relationship order, not the included order', () => {
    assert.deepStrictEqual(
      readTidalSearchIds(body('albums', ['a', 'b']), 'albums'),
      ['a', 'b']
    );
  });

  it('accepts a single resource object as data', () => {
    const single = { data: body('tracks', ['t']).data[0] };
    assert.deepStrictEqual(readTidalSearchIds(single, 'tracks'), ['t']);
  });

  it('returns nothing for other types, empty or malformed bodies', () => {
    assert.deepStrictEqual(
      readTidalSearchIds(body('albums', ['a']), 'tracks'),
      []
    );
    assert.deepStrictEqual(readTidalSearchIds({ data: [] }, 'albums'), []);
    assert.deepStrictEqual(readTidalSearchIds(null, 'albums'), []);
  });
});

describe('withIncludedAttributes', () => {
  it('adds titles from included resources, keeping order and meta', () => {
    const body = {
      data: [
        { id: '2', type: 'tracks', meta: { trackNumber: 1 } },
        { id: '1', type: 'tracks', meta: { trackNumber: 2 } },
        { id: '9', type: 'videos', meta: { trackNumber: 3 } },
      ],
      included: [
        { id: '1', type: 'tracks', attributes: { title: 'B' } },
        { id: '2', type: 'tracks', attributes: { title: 'A' } },
      ],
    };
    assert.deepStrictEqual(withIncludedAttributes(body), [
      {
        id: '2',
        type: 'tracks',
        meta: { trackNumber: 1 },
        attributes: { title: 'A' },
      },
      {
        id: '1',
        type: 'tracks',
        meta: { trackNumber: 2 },
        attributes: { title: 'B' },
      },
      { id: '9', type: 'videos', meta: { trackNumber: 3 } },
    ]);
  });

  it('copes with missing data or included', () => {
    assert.deepStrictEqual(withIncludedAttributes({}), []);
    assert.deepStrictEqual(
      withIncludedAttributes({ data: [{ id: '1', type: 'tracks' }] }),
      [{ id: '1', type: 'tracks' }]
    );
  });
});
