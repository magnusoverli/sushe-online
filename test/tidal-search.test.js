const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
  buildTidalSearchUrl,
  readTidalSearchIds,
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
