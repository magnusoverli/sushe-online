const { describe, it, mock } = require('node:test');
const assert = require('node:assert');
const { createTidalService } = require('../services/tidal-service.js');
const { createMockLogger } = require('./helpers');

// TIDAL's current search answer: one search-result resource whose
// relationship list holds the hits in relevance order.
const albumHits = (...ids) => ({
  data: [
    {
      id: 'q',
      type: 'searchResults',
      relationships: {
        albums: { data: ids.map((id) => ({ id, type: 'albums' })) },
      },
    },
  ],
});

describe('tidal-service searchAlbum', () => {
  it('returns the first result id (album-artist query order)', async () => {
    const fetch = mock.fn(async () => ({
      ok: true,
      json: async () => albumHits('12345', '67890'),
    }));
    const service = createTidalService({
      fetch,
      userService: {},
      logger: createMockLogger(),
    });

    const result = await service.searchAlbum(
      'Radiohead',
      'OK Computer',
      'tok',
      'US'
    );

    assert.deepStrictEqual(result, { id: '12345' });
    // Pure ASCII → a single query form (no extra fallback request).
    assert.strictEqual(fetch.mock.calls.length, 1);
    const url = new URL(fetch.mock.calls[0].arguments[0]);
    assert.strictEqual(url.pathname, '/v2/searchResults');
    assert.strictEqual(
      url.searchParams.get('filter[query]'),
      'OK Computer Radiohead',
      'query is "album artist", in filter[query] (not the path)'
    );
    assert.strictEqual(url.searchParams.get('include'), 'albums');
    assert.strictEqual(url.searchParams.get('countryCode'), 'US');
  });

  it('falls back to a romanized query for Cyrillic names', async () => {
    // Native-script query returns nothing; the romanized fallback resolves.
    const fetch = mock.fn(async (url) => ({
      ok: true,
      json: async () =>
        url.includes('Patriarkh') ? albumHits('rom-1') : albumHits(),
    }));
    const service = createTidalService({
      fetch,
      userService: {},
      logger: createMockLogger(),
    });

    const result = await service.searchAlbum(
      'Патриархь',
      'Prophet Ilja',
      'tok',
      'US'
    );

    assert.deepStrictEqual(result, { id: 'rom-1' });
    // First the native (percent-encoded Cyrillic) form, then the romanized one.
    assert.strictEqual(fetch.mock.calls.length, 2);
  });

  it('returns null when no query form yields a result', async () => {
    const fetch = mock.fn(async () => ({
      ok: true,
      json: async () => albumHits(),
    }));
    const service = createTidalService({
      fetch,
      userService: {},
      logger: createMockLogger(),
    });

    const result = await service.searchAlbum(
      'Патриархь',
      'Prophet Ilja',
      'tok',
      'US'
    );

    assert.strictEqual(result, null);
  });

  it('throws on a non-OK API response', async () => {
    const fetch = mock.fn(async () => ({
      ok: false,
      status: 503,
      text: async () => 'service unavailable',
    }));
    const logger = createMockLogger();
    const service = createTidalService({ fetch, userService: {}, logger });

    await assert.rejects(
      () => service.searchAlbum('Radiohead', 'OK Computer', 'tok', 'US'),
      /Tidal API error 503/
    );
    assert.strictEqual(logger.warn.mock.calls.length, 1);
  });
});
