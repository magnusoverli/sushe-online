const { describe, it, mock } = require('node:test');
const assert = require('node:assert');

const { createAlbumService } = require('../services/album-service');
const { TransactionAbort } = require('../db/transaction');
const { createMockLogger, createMockPool } = require('./helpers');

// Valid 1x1 RGBA PNG. Every chunk CRC verifies.
const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=';

describe('album-service', () => {
  const incoming = { artist: 'The Lights', album: 'North' };
  const candidates = ['a', 'b', 'c', 'd', 'e'].map((album_id) => ({
    ...incoming,
    album_id,
    has_cover: album_id === 'b',
  }));

  it('checks the three best matches without reading exclusions for a new manual album', async () => {
    const db = createMockPool([{ rows: candidates }]);
    const result = await createAlbumService({ db }).checkSimilar(incoming);
    assert.deepStrictEqual(result, {
      hasSimilar: true,
      shouldAutoMerge: true,
      matches: candidates.slice(0, 3).map(({ album_id, has_cover }) => ({
        ...incoming,
        album_id,
        hasCover: has_cover,
        confidence: 100,
        shouldAutoMerge: true,
      })),
    });
    assert.strictEqual(db.raw.mock.callCount(), 1);
  });

  it('keeps concurrent candidate snapshots independent and falls back to a full read without a reset token', async () => {
    const {
      createDuplicateCandidates,
    } = require('../services/duplicate-candidates');
    const delay = Promise.withResolvers();
    const snapshot = (version, album) => ({
      rows: [
        { snapshot: version, token: 't' },
        ...(album ? [{ ...candidates[0], id: 1, album }] : []),
      ],
    });
    const responses = [
      snapshot('base', 'old'),
      delay.promise,
      snapshot('new', 'latest'),
      snapshot('same'),
      { rows: [] },
      { rows: candidates },
    ];
    const db = { raw: mock.fn(async () => responses.shift()) };
    const read = createDuplicateCandidates({ db });
    const prior = await read();
    const slow = read();
    assert.strictEqual((await read())[0].album, 'latest');
    delay.resolve(snapshot('earlier', 'intermediate'));
    assert.strictEqual((await slow)[0].album, 'intermediate');
    assert.strictEqual(prior[0].album, 'old');
    assert.strictEqual((await read())[0].album, 'latest');
    assert.deepStrictEqual(await read(), candidates);
    assert.deepStrictEqual(db.raw.mock.calls.at(-1).arguments[1], []);
  });

  it('reads only exclusions involving the incoming ID, in either direction', async () => {
    const db = createMockPool([
      { rows: candidates },
      {
        rows: [
          { album_id_1: 'a', album_id_2: 'bb' },
          { album_id_1: 'bb', album_id_2: 'c' },
        ],
      },
    ]);
    const result = await createAlbumService({ db }).checkSimilar({
      ...incoming,
      album_id: 'bb',
    });
    assert.deepStrictEqual(
      result.matches.map((m) => m.album_id),
      ['b', 'd', 'e']
    );
    assert.strictEqual(db.raw.mock.callCount(), 2);
    const [sql, params] = db.raw.mock.calls[1].arguments;
    assert.match(sql, /WHERE album_id_1 = \$1 OR album_id_2 = \$1/);
    assert.deepStrictEqual(params, ['bb']);
  });

  it('updateSummary should throw 404 when album does not exist', async () => {
    const pool = createMockPool([{ rows: [], rowCount: 0 }]);

    const service = createAlbumService({
      db: pool,
      logger: createMockLogger(),
      upsertAlbumRecord: mock.fn(),
    });

    await assert.rejects(
      () => service.updateSummary('missing', 'Summary', 'manual'),
      (err) => {
        assert.ok(err instanceof TransactionAbort);
        assert.strictEqual(err.statusCode, 404);
        assert.strictEqual(err.body.error, 'Album not found');
        return true;
      }
    );

    assert.strictEqual(pool.query.mock.calls.length, 1);
    assert.deepStrictEqual(pool.query.mock.calls[0].arguments[1], [
      'Summary',
      'manual',
      'missing',
    ]);
  });

  for (const [name, changed_summary, changed_source, patch] of [
    ['the new summary', true, false, { summary: 'New summary' }],
    ['the new source', false, true, { summary_source: 'manual' }],
    ['nothing for an unchanged album', false, false, null],
  ]) {
    it(`updateSummary publishes ${name}`, async () => {
      const albumMetadataUpdated = mock.fn();
      const db = createMockPool([
        { rows: [{ changed_summary, changed_source }], rowCount: 1 },
        { rows: [{ album_id: 'a1', user_ids: ['user-1'] }] },
      ]);
      const service = createAlbumService({
        db,
        broadcast: { albumMetadataUpdated },
      });

      await service.updateSummary('a1', 'New summary', 'manual');

      assert.strictEqual(db.raw.mock.callCount(), patch ? 2 : 1);
      assert.deepStrictEqual(
        albumMetadataUpdated.mock.calls.map((call) => call.arguments),
        patch ? [['user-1', 'a1', patch]] : []
      );
    });
  }

  it('updateCountry should update and invalidate caches for affected users', async () => {
    const responseCache = { invalidate: mock.fn() };
    const albumMetadataUpdated = mock.fn();
    const pool = createMockPool([
      { rows: [], rowCount: 1 },
      { rows: [{ user_ids: ['user-1'] }], rowCount: 1 },
    ]);

    const service = createAlbumService({
      db: pool,
      logger: createMockLogger(),
      upsertAlbumRecord: mock.fn(),
      responseCache,
      broadcast: { albumMetadataUpdated },
    });

    await service.updateCountry('a1', ' Norway ', 'user1');

    assert.strictEqual(pool.query.mock.calls.length, 2);
    const [country, updatedAt, albumId] = pool.query.mock.calls[0].arguments[1];
    assert.strictEqual(country, 'Norway');
    assert.ok(updatedAt instanceof Date);
    assert.strictEqual(albumId, 'a1');
    assert.ok(
      pool.query.mock.calls[1].arguments[0].includes(
        'SELECT DISTINCT l.user_id'
      )
    );
    assert.strictEqual(responseCache.invalidate.mock.calls.length, 3);
    assert.strictEqual(
      responseCache.invalidate.mock.calls[0].arguments[0],
      ':user-1'
    );
    assert.deepStrictEqual(albumMetadataUpdated.mock.calls[0].arguments, [
      'user-1',
      'a1',
      { country: 'Norway' },
    ]);
  });

  it('updateCountry returns 404 without publishing changes for a missing album', async () => {
    const db = createMockPool([{ rows: [], rowCount: 0 }]);
    const albumMetadataUpdated = mock.fn();
    const service = createAlbumService({
      db,
      broadcast: { albumMetadataUpdated },
    });
    await assert.rejects(service.updateCountry('missing', 'Norway', 'user1'), {
      statusCode: 404,
      body: { error: 'Album not found' },
    });
    assert.strictEqual(db.raw.mock.callCount(), 1);
    assert.strictEqual(albumMetadataUpdated.mock.callCount(), 0);
  });

  it('updateGenres should reject empty genre updates', async () => {
    const pool = createMockPool([{ rows: [{ album_id: 'a1' }] }]);

    const service = createAlbumService({
      db: pool,
      logger: createMockLogger(),
      upsertAlbumRecord: mock.fn(),
    });

    await assert.rejects(
      () => service.updateGenres('a1', {}, 'user1'),
      (err) => {
        assert.ok(err instanceof TransactionAbort);
        assert.strictEqual(err.statusCode, 400);
        assert.strictEqual(err.body.error, 'No genre updates provided');
        return true;
      }
    );
  });

  it('updateGenres delegates current edits to manual taxonomy overrides', async () => {
    const taxonomyUpdatedAt = new Date('2026-08-17T12:00:00.000Z');
    const albumTaxonomyService = {
      applyManualGenreOverrides: mock.fn(async () => ({
        taxonomy_updated_at: taxonomyUpdatedAt,
      })),
      resetManualGenreOverrides: mock.fn(async () => ({})),
    };
    const albumTaxonomyUpdated = mock.fn();
    const pool = createMockPool([
      { rows: [{ user_ids: ['user-1'] }], rowCount: 1 },
    ]);
    const service = createAlbumService({
      db: pool,
      logger: createMockLogger(),
      upsertAlbumRecord: mock.fn(),
      albumTaxonomyService,
      broadcast: { albumTaxonomyUpdated },
    });

    await service.updateGenres(
      'album-1',
      { genre_1: ' Dream Pop ', genre_2: null },
      'user-1'
    );

    assert.deepStrictEqual(
      albumTaxonomyService.applyManualGenreOverrides.mock.calls[0].arguments,
      [
        'album-1',
        { genre_1: ' Dream Pop ', genre_2: null },
        { updatedBy: 'user-1' },
      ]
    );
    assert.deepStrictEqual(albumTaxonomyUpdated.mock.calls[0].arguments, [
      'user-1',
      'album-1',
      taxonomyUpdatedAt,
    ]);
  });

  it('updateGenres should throw 404 when no album row is updated', async () => {
    const pool = createMockPool([{ rows: [], rowCount: 0 }]);

    const service = createAlbumService({
      db: pool,
      logger: createMockLogger(),
      upsertAlbumRecord: mock.fn(),
    });

    await assert.rejects(
      () =>
        service.updateGenres('missing', { genre_1: 'Black Metal' }, 'user1'),
      (err) => {
        assert.ok(err instanceof TransactionAbort);
        assert.strictEqual(err.statusCode, 404);
        assert.strictEqual(err.body.error, 'Album not found');
        return true;
      }
    );

    assert.ok(
      pool.query.mock.calls.some((call) =>
        call.arguments[0].includes('SELECT album_taxonomy')
      )
    );
  });

  it('batchUpdate should reject non-string metadata values', async () => {
    const client = {
      query: mock.fn(async (sql) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
          return { rows: [], rowCount: 0 };
        }
        return { rows: [], rowCount: 0 };
      }),
      release: mock.fn(),
    };

    const pool = {
      connect: mock.fn(async () => client),
      query: mock.fn(async () => ({ rows: [], rowCount: 0 })),
    };
    pool.raw = pool.query;
    // Match the canonical datastore surface so album-service's
    // db.withTransaction(cb) runs the callback with the mock client.
    pool.withTransaction = mock.fn(async (cb) => {
      await client.query('BEGIN');
      try {
        const r = await cb(client);
        await client.query('COMMIT');
        return r;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    });

    const service = createAlbumService({
      db: pool,
      logger: createMockLogger(),
      upsertAlbumRecord: mock.fn(),
    });

    await assert.rejects(
      () =>
        service.batchUpdate(
          [
            {
              albumId: 'a1',
              country: 123,
            },
          ],
          'user1'
        ),
      (err) => {
        assert.ok(err instanceof TransactionAbort);
        assert.strictEqual(err.statusCode, 400);
        assert.strictEqual(err.body.error, 'Invalid country value');
        return true;
      }
    );
  });

  it('batchUpdate should resolve two-letter country codes', async () => {
    const responseCache = { invalidate: mock.fn() };
    const albumMetadataUpdated = mock.fn();
    const pool = createMockPool([
      { rows: [], rowCount: 0 },
      { rows: [{ album_id: 'a1' }], rowCount: 1 },
      { rows: [], rowCount: 0 },
      { rows: [{ user_ids: ['user-1'] }], rowCount: 1 },
    ]);

    const service = createAlbumService({
      db: pool,
      logger: createMockLogger(),
      upsertAlbumRecord: mock.fn(),
      responseCache,
      broadcast: { albumMetadataUpdated },
    });

    const updated = await service.batchUpdate(
      [{ albumId: 'a1', country: 'no' }],
      'user1'
    );

    assert.strictEqual(updated, 1);
    assert.strictEqual(pool.query.mock.calls[1].arguments[1][0], 'Norway');
    assert.deepStrictEqual(albumMetadataUpdated.mock.calls[0].arguments, [
      'user-1',
      'a1',
      { country: 'Norway' },
    ]);
  });

  it('batchUpdate applies genre fields as taxonomy overrides in its transaction', async () => {
    const taxonomyUpdatedAt = new Date('2026-08-17T12:00:00.000Z');
    const albumTaxonomyUpdated = mock.fn();
    const pool = createMockPool([
      { rows: [], rowCount: 0 },
      {
        rows: [
          {
            album_id: 'album-1',
            album_taxonomy: { schema_version: 1, manual_overrides: {} },
          },
        ],
      },
      {
        rows: [{ album_id: 'album-1', taxonomy_updated_at: taxonomyUpdatedAt }],
      },
      { rows: [], rowCount: 0 },
      { rows: [{ user_ids: ['user-1'] }], rowCount: 1 },
    ]);
    const service = createAlbumService({
      db: pool,
      logger: createMockLogger(),
      upsertAlbumRecord: mock.fn(),
      broadcast: { albumTaxonomyUpdated },
    });

    const updated = await service.batchUpdate(
      [{ albumId: 'album-1', genre_1: 'Rock', genre_2: null }],
      'user-1'
    );

    assert.strictEqual(updated, 1);
    const { album_taxonomy, genre_1, genre_2 } = JSON.parse(
      pool.query.mock.calls[2].arguments[1][1][0]
    );
    assert.strictEqual(genre_1, 'Rock');
    assert.strictEqual(genre_2, '');
    assert.strictEqual(album_taxonomy.manual_overrides.genre_2.value, null);
    assert.strictEqual(
      album_taxonomy.manual_overrides.genre_1.updated_by,
      'user-1'
    );
    assert.deepStrictEqual(albumTaxonomyUpdated.mock.calls[0].arguments, [
      'user-1',
      'album-1',
      taxonomyUpdatedAt,
    ]);
  });

  it('markDistinct should resolve string user _id to numeric created_by', async () => {
    const pool = {
      query: mock.fn(async (sql, params) => {
        if (sql.includes('SELECT id FROM users WHERE _id = $1')) {
          assert.deepStrictEqual(params, ['user-cuid-123']);
          return { rows: [{ id: 77 }], rowCount: 1 };
        }

        if (sql.includes('INSERT INTO album_distinct_pairs')) {
          assert.deepStrictEqual(params, ['album-a', 'album-z', 77]);
          return { rows: [], rowCount: 1 };
        }

        return { rows: [], rowCount: 0 };
      }),
      connect: mock.fn(async () => ({
        query: mock.fn(async () => ({ rows: [], rowCount: 0 })),
        release: mock.fn(),
      })),
    };
    pool.raw = pool.query;

    const service = createAlbumService({
      db: pool,
      logger: createMockLogger(),
      upsertAlbumRecord: mock.fn(),
    });

    await service.markDistinct('album-z', 'album-a', 'user-cuid-123');

    assert.strictEqual(pool.query.mock.calls.length, 2);
  });

  it('markDistinct should fall back to null created_by when user is unknown', async () => {
    const pool = {
      query: mock.fn(async (sql, params) => {
        if (sql.includes('SELECT id FROM users WHERE _id = $1')) {
          assert.deepStrictEqual(params, ['missing-user']);
          return { rows: [], rowCount: 0 };
        }

        if (sql.includes('INSERT INTO album_distinct_pairs')) {
          assert.deepStrictEqual(params, ['album-1', 'album-2', null]);
          return { rows: [], rowCount: 1 };
        }

        return { rows: [], rowCount: 0 };
      }),
      connect: mock.fn(async () => ({
        query: mock.fn(async () => ({ rows: [], rowCount: 0 })),
        release: mock.fn(),
      })),
    };
    pool.raw = pool.query;

    const service = createAlbumService({
      db: pool,
      logger: createMockLogger(),
      upsertAlbumRecord: mock.fn(),
    });

    await service.markDistinct('album-1', 'album-2', 'missing-user');

    assert.strictEqual(pool.query.mock.calls.length, 2);
  });

  it('updateCoverImage should process and store an explicit cover replacement', async () => {
    const updatedAt = new Date('2026-05-11T10:20:34.794Z');
    const thumbnailUpdatedAt = new Date('2026-05-11T10:20:35.794Z');
    const responseCache = { invalidate: mock.fn() };
    const albumMetadataUpdated = mock.fn();
    const pool = createMockPool([
      {
        rows: [
          {
            album_id: 'album-1',
            cover_image_updated_at: updatedAt,
            cover_thumbnail_updated_at: thumbnailUpdatedAt,
          },
        ],
        rowCount: 1,
      },
      { rows: [{ user_ids: ['user-1'] }], rowCount: 1 },
    ]);

    const service = createAlbumService({
      db: pool,
      logger: createMockLogger(),
      upsertAlbumRecord: mock.fn(),
      responseCache,
      broadcast: { albumMetadataUpdated },
    });

    const result = await service.updateCoverImage(
      'album-1',
      PNG_1X1_BASE64,
      'user-1'
    );

    assert.strictEqual(result.albumId, 'album-1');
    assert.strictEqual(result.format, 'JPEG');
    assert.strictEqual(result.coverImageUpdatedAt, updatedAt);
    assert.strictEqual(result.coverThumbnailUpdatedAt, thumbnailUpdatedAt);
    assert.strictEqual(result.thumbnailFormat, 'JPEG');
    assert.strictEqual(pool.query.mock.calls.length, 2);
    assert.ok(
      pool.query.mock.calls[0].arguments[0].includes(
        'cover_image_updated_at = NOW()'
      )
    );
    assert.ok(Buffer.isBuffer(pool.query.mock.calls[0].arguments[1][0]));
    assert.ok(Buffer.isBuffer(pool.query.mock.calls[0].arguments[1][2]));
    assert.ok(
      pool.query.mock.calls[0].arguments[0].includes(
        'cover_thumbnail_updated_at = NOW()'
      )
    );
    assert.strictEqual(responseCache.invalidate.mock.calls.length, 3);
    assert.match(
      albumMetadataUpdated.mock.calls[0].arguments[2].cover_image_url,
      /\/api\/albums\/album-1\/cover\?v=/
    );
  });

  it('updates a source observation only while the user still owns the album', async () => {
    const apply = mock.fn(async () => ({
      result: { albumId: 'album-1', status: 'applied' },
      warnings: [],
    }));
    const pool = createMockPool([
      { rows: [], rowCount: 0 },
      { rows: [{ _id: 'item-1' }], rowCount: 1 },
      { rows: [], rowCount: 0 },
      { rows: [{ user_id: 'user-1' }], rowCount: 1 },
    ]);
    const responseCache = { invalidate: mock.fn() };
    const service = createAlbumService({
      db: pool,
      logger: createMockLogger(),
      upsertAlbumRecord: mock.fn(),
      responseCache,
      sourceObservationService: { apply },
    });
    const observation = { schemaVersion: 1 };

    const result = await service.updateSourceObservation(
      'album-1',
      observation,
      'user-1'
    );

    assert.strictEqual(result.result.status, 'applied');
    assert.strictEqual(apply.mock.calls.length, 1);
    assert.strictEqual(apply.mock.calls[0].arguments[1], 'album-1');
    assert.strictEqual(apply.mock.calls[0].arguments[2], observation);
    assert.strictEqual(responseCache.invalidate.mock.calls.length, 1);
    assert.ok(
      pool.query.mock.calls[1].arguments[0].includes('FOR SHARE OF li')
    );
  });

  it('does not apply a delayed observation after list membership is removed', async () => {
    const apply = mock.fn();
    const pool = createMockPool([
      { rows: [], rowCount: 0 },
      { rows: [], rowCount: 0 },
    ]);
    const service = createAlbumService({
      db: pool,
      logger: createMockLogger(),
      upsertAlbumRecord: mock.fn(),
      sourceObservationService: { apply },
    });

    await assert.rejects(
      () => service.updateSourceObservation('album-1', {}, 'user-1'),
      (error) => error instanceof TransactionAbort && error.statusCode === 404
    );
    assert.strictEqual(apply.mock.calls.length, 0);
  });

  it('broadcasts availability added by a delayed source observation', async () => {
    const apply = mock.fn(async () => ({
      result: {
        albumId: 'album-1',
        status: 'applied',
        providerHints: ['spotify'],
      },
      warnings: [],
    }));
    const pool = createMockPool([
      { rows: [], rowCount: 0 },
      { rows: [{ _id: 'item-1' }], rowCount: 1 },
      { rows: [], rowCount: 0 },
      { rows: [{ user_id: 'user-1' }], rowCount: 1 },
      {
        rows: [
          {
            user_id: 'user-1',
            availability: ['spotify'],
            availability_links: [
              {
                service: 'spotify',
                url: 'https://open.spotify.com/album/1',
              },
            ],
          },
        ],
        rowCount: 1,
      },
    ]);
    const albumAvailabilityUpdated = mock.fn();
    const service = createAlbumService({
      db: pool,
      logger: createMockLogger(),
      upsertAlbumRecord: mock.fn(),
      responseCache: { invalidate: mock.fn() },
      sourceObservationService: { apply },
      broadcast: { albumAvailabilityUpdated },
    });

    await service.updateSourceObservation('album-1', {}, 'user-1');

    assert.deepStrictEqual(albumAvailabilityUpdated.mock.calls[0].arguments, [
      'user-1',
      'album-1',
      ['spotify'],
      [
        {
          service: 'spotify',
          url: 'https://open.spotify.com/album/1',
        },
      ],
    ]);
  });

  it('updateCoverImage should reject invalid cover payloads', async () => {
    const pool = createMockPool();
    const service = createAlbumService({
      db: pool,
      logger: createMockLogger(),
      upsertAlbumRecord: mock.fn(),
    });

    await assert.rejects(
      () => service.updateCoverImage('album-1', '', 'user-1'),
      (err) => {
        assert.ok(err instanceof TransactionAbort);
        assert.strictEqual(err.statusCode, 400);
        assert.strictEqual(err.body.error, 'cover_image is required');
        return true;
      }
    );
    assert.strictEqual(pool.query.mock.calls.length, 0);
  });
});
