const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  createArtistImageService,
  isDeezerPlaceholder,
  FOUND_TTL_MS,
  MISSING_TTL_MS,
} = require('../services/artist-image-service');
const { createMockLogger } = require('./helpers');

const MBID = '5f6ab597-f57a-40da-be9e-adad48708203';
const DEEZER_PHOTO =
  'https://cdn-images.dzcdn.net/images/artist/abc/250x250.jpg';
const DEEZER_PLACEHOLDER =
  'https://cdn-images.dzcdn.net/images/artist//250x250-000000-80-0-0.jpg';

function json(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function fixture({ deezer, musicbrainz, wikidata, cached = null, now } = {}) {
  const saved = [];
  const calls = { deezer: 0, musicbrainz: 0, wikidata: 0 };
  const repository = {
    find: async () => cached,
    save: async ({ mbid, nameKey }, image) => {
      saved.push({ mbid, nameKey, ...image });
    },
  };
  const fetch = async (url, options) => {
    assert.match(options.headers['User-Agent'], /^SuSheOnline\//);
    if (url.startsWith('https://api.deezer.com/')) {
      calls.deezer++;
      return typeof deezer === 'function' ? deezer(url) : json(deezer);
    }
    if (url.startsWith('https://www.wikidata.org/')) {
      calls.wikidata++;
      return typeof wikidata === 'function' ? wikidata(url) : json(wikidata);
    }
    throw new Error(`Unexpected URL ${url}`);
  };
  const mbFetch = async (url, options, priority) => {
    calls.musicbrainz++;
    assert.equal(priority, 'low');
    assert.match(url, new RegExp(`/artist/${MBID}\\?inc=url-rels&fmt=json$`));
    if (typeof musicbrainz === 'function') return musicbrainz(url, options);
    return json(musicbrainz);
  };
  const service = createArtistImageService({
    repository,
    fetch,
    mbFetch,
    userAgent: 'SuSheOnline/1.0 ( https://example.org )',
    logger: createMockLogger(),
    now,
  });
  return { service, saved, calls };
}

const wikidataArtist = {
  relations: [
    {
      type: 'wikidata',
      url: { resource: 'https://www.wikidata.org/wiki/Q123' },
    },
  ],
};
const wikidataClaims = {
  claims: {
    P18: [{ mainsnak: { datavalue: { value: 'Some Band live.jpg' } } }],
  },
};

describe('artist image service', () => {
  it('uses the Deezer photo of the exact-name artist and stores it', async () => {
    const f = fixture({
      deezer: (url) => {
        assert.match(url, /search\/artist\?q=Bjork&limit=30$/);
        return json({
          data: [
            { id: 1, name: 'Björk', picture_medium: DEEZER_PHOTO },
            { id: 2, name: 'Björk Tribute', picture_medium: 'other' },
          ],
        });
      },
    });
    const image = await f.service.resolve({ mbid: MBID, name: 'Björk' });
    assert.deepEqual(image, { url: DEEZER_PHOTO, source: 'deezer' });
    assert.equal(f.calls.musicbrainz, 0);
    assert.deepEqual(f.saved, [
      {
        mbid: MBID,
        nameKey: 'björk',
        imageUrl: DEEZER_PHOTO,
        source: 'deezer',
      },
    ]);
  });

  it('falls back to Wikidata when Deezer has only a placeholder or an ambiguous name', async () => {
    for (const data of [
      [{ id: 1, name: 'Some Band', picture_medium: DEEZER_PLACEHOLDER }],
      [
        { id: 1, name: 'Some Band', picture_medium: DEEZER_PHOTO },
        { id: 2, name: 'Some Band', picture_medium: DEEZER_PHOTO },
      ],
    ]) {
      const f = fixture({
        deezer: { data },
        musicbrainz: wikidataArtist,
        wikidata: (url) => {
          assert.match(url, /entity=Q123&property=P18&format=json$/);
          return json(wikidataClaims);
        },
      });
      const image = await f.service.resolve({ mbid: MBID, name: 'Some Band' });
      assert.deepEqual(image, {
        url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Some_Band_live.jpg?width=250',
        source: 'wikidata',
      });
    }
  });

  it('stores a miss only when every source answered', async () => {
    const answered = fixture({
      deezer: { data: [] },
      musicbrainz: { relations: [] },
    });
    assert.deepEqual(
      await answered.service.resolve({ mbid: MBID, name: 'Nobody' }),
      { url: null, source: null }
    );
    assert.deepEqual(answered.saved, [
      { mbid: MBID, nameKey: 'nobody', imageUrl: null, source: null },
    ]);

    const failed = fixture({
      deezer: () => json({}, 429),
      musicbrainz: { relations: [] },
    });
    assert.deepEqual(
      await failed.service.resolve({ mbid: MBID, name: 'Nobody' }),
      { temporary: true }
    );
    assert.deepEqual(failed.saved, []);
  });

  it('does not store a miss when Wikidata answers 200 with an error', async () => {
    for (const body of [
      { error: { code: 'maxlag', info: 'Waiting for a database server' } },
      {},
    ]) {
      const f = fixture({
        deezer: { data: [] },
        musicbrainz: wikidataArtist,
        wikidata: body,
      });
      assert.deepEqual(
        await f.service.resolve({ mbid: MBID, name: 'Some Band' }),
        { temporary: true }
      );
      assert.deepEqual(f.saved, []);
    }
  });

  it('treats a MusicBrainz 404 as no picture rather than a failure', async () => {
    const f = fixture({
      deezer: { data: [] },
      musicbrainz: () => {
        throw Object.assign(
          new Error('MusicBrainz API responded with status 404'),
          {
            status: 404,
          }
        );
      },
    });
    await f.service.resolve({ mbid: MBID, name: 'Gone' });
    assert.equal(f.saved.length, 1);
    assert.equal(f.calls.wikidata, 0);
  });

  it('serves fresh cached results without calling any provider', async () => {
    const now = () => Date.parse('2026-12-16T00:00:00Z');
    for (const [cached, expected] of [
      [
        {
          imageUrl: DEEZER_PHOTO,
          source: 'deezer',
          checkedAt: new Date(now() - FOUND_TTL_MS + 1000),
        },
        { url: DEEZER_PHOTO, source: 'deezer' },
      ],
      [
        {
          imageUrl: null,
          source: null,
          checkedAt: new Date(now() - MISSING_TTL_MS + 1000),
        },
        { url: null, source: null },
      ],
    ]) {
      const f = fixture({ cached, now });
      assert.deepEqual(
        await f.service.resolve({ mbid: MBID, name: 'X' }),
        expected
      );
      assert.deepEqual(f.calls, { deezer: 0, musicbrainz: 0, wikidata: 0 });
    }
  });

  it('looks up again once a cached entry has expired', async () => {
    const now = () => Date.parse('2026-12-16T00:00:00Z');
    const f = fixture({
      now,
      cached: {
        imageUrl: null,
        source: null,
        checkedAt: new Date(now() - MISSING_TTL_MS - 1),
      },
      deezer: { data: [{ id: 1, name: 'X', picture_medium: DEEZER_PHOTO }] },
    });
    assert.equal(
      (await f.service.resolve({ mbid: MBID, name: 'X' })).url,
      DEEZER_PHOTO
    );
    assert.equal(f.calls.deezer, 1);
  });

  it('isolates concurrent searches for different names and shares canonical equivalents', async () => {
    const f = fixture({
      deezer: (url) => {
        const name = new URL(url).searchParams.get('q');
        return json({
          data: [{ id: 1, name, picture_medium: `https://img/${name}` }],
        });
      },
    });
    const results = await Promise.all(
      ['First', 'Björk', ' BJO\u0308RK '].map((name) =>
        f.service.resolve({ mbid: MBID, name })
      )
    );
    assert.deepEqual(
      results.map((r) => r.url),
      ['https://img/First', 'https://img/Bjork', 'https://img/Bjork']
    );
    assert.equal(f.calls.deezer, 2);
    assert.deepEqual(f.saved.map((r) => r.nameKey).sort(), ['björk', 'first']);
  });

  it('shares one lookup between concurrent callers and cancels it when all leave', async () => {
    let release;
    let seenSignal;
    const f = fixture({
      deezer: () => new Promise((resolve) => (release = resolve)),
      musicbrainz: (_url, options) => {
        seenSignal = options.signal;
        return new Promise(() => {});
      },
    });
    const a = new AbortController();
    const b = new AbortController();
    const first = f.service.resolve({
      mbid: MBID,
      name: 'X',
      signal: a.signal,
    });
    const second = f.service.resolve({
      mbid: MBID.toUpperCase(),
      name: 'X',
      signal: b.signal,
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(f.calls.deezer, 1);
    release(json({ data: [] }));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(f.calls.musicbrainz, 1);
    a.abort(new Error('first left'));
    await assert.rejects(first, /first left/);
    assert.equal(seenSignal.aborted, false);
    b.abort(new Error('second left'));
    await assert.rejects(second, /second left/);
    assert.equal(seenSignal.aborted, true);
  });

  it('rejects requests without a valid MusicBrainz ID or name', async () => {
    const f = fixture();
    for (const request of [
      { mbid: 'nope', name: 'X' },
      { mbid: undefined, name: 'X' },
      { mbid: MBID, name: '' },
      { mbid: MBID, name: ['X'] },
      { mbid: MBID, name: 'x'.repeat(301) },
      { mbid: MBID, name: 'X\0Y' },
      { mbid: MBID, name: 'X', fallback: 'unknown' },
    ]) {
      await assert.rejects(f.service.resolve(request), { status: 400 });
    }
  });

  it('keeps working when the cache table cannot be read or written', async () => {
    const service = createArtistImageService({
      repository: {
        find: async () => {
          throw new Error('db down');
        },
        save: async () => {
          throw new Error('db down');
        },
      },
      fetch: async () =>
        json({ data: [{ id: 1, name: 'X', picture_medium: DEEZER_PHOTO }] }),
      mbFetch: async () => json({ relations: [] }),
      userAgent: 'SuSheOnline/1.0',
      logger: createMockLogger(),
    });
    assert.equal(
      (await service.resolve({ mbid: MBID, name: 'X' })).url,
      DEEZER_PHOTO
    );
  });

  it('recognises the Deezer no-photo placeholder', () => {
    assert.equal(isDeezerPlaceholder(DEEZER_PLACEHOLDER), true);
    assert.equal(isDeezerPlaceholder(DEEZER_PHOTO), false);
  });
});
