const { describe, it, mock } = require('node:test');
const assert = require('node:assert');
const { createCatalogCleanupService } = require('../services/catalog-cleanup');
const { asMockDb } = require('./helpers');

function createMockLogger() {
  return {
    info: mock.fn(),
    warn: mock.fn(),
    error: mock.fn(),
    debug: mock.fn(),
  };
}

describe('catalog cleanup service', () => {
  it('builds cleanup preview with orphan counts and samples', async () => {
    const query = mock.fn(async (sql) => {
      if (sql.includes('FROM pg_tables')) {
        return {
          rows: [
            { tablename: 'list_items' },
            { tablename: 'recommendations' },
            { tablename: 'album_service_mappings' },
            { tablename: 'artist_service_aliases' },
            { tablename: 'album_distinct_pairs' },
          ],
        };
      }

      if (sql.includes('FROM album_distinct_pairs adp')) {
        return { rows: [{ count: 1 }] };
      }

      if (
        sql.includes('FROM albums a') &&
        sql.includes('orphan_albums_total')
      ) {
        return {
          rows: [
            {
              total_albums: 846,
              orphan_albums_total: 401,
              orphan_albums_eligible: 12,
              orphan_albums_too_young: 4,
            },
          ],
        };
      }

      if (sql.includes('SELECT a.album_id, a.artist, a.album, a.created_at')) {
        return {
          rows: [
            {
              album_id: 'internal-a',
              artist: 'Artist A',
              album: 'Album A',
              created_at: new Date('2024-01-01T00:00:00Z'),
            },
          ],
        };
      }

      return { rows: [] };
    });

    const service = createCatalogCleanupService({
      db: asMockDb({ query }),
      logger: createMockLogger(),
    });

    const preview = await service.getPreview({
      minAgeDays: 45,
      sampleLimit: 5,
    });

    assert.strictEqual(preview.minAgeDays, 45);
    assert.strictEqual(preview.totalAlbums, 846);
    assert.strictEqual(preview.orphanAlbumsTotal, 401);
    assert.strictEqual(preview.orphanAlbums, 12);
    assert.strictEqual(preview.orphanAlbumsTooYoung, 4);
    assert.strictEqual(preview.distinctPairReferences, 1);
    assert.strictEqual(preview.sampleAlbums.length, 1);
    assert.strictEqual(query.mock.calls.length > 0, true);
  });

  it('aborts execute when preview count is stale', async () => {
    const query = mock.fn(async (sql) => {
      if (sql === 'BEGIN' || sql === 'ROLLBACK' || sql === 'COMMIT') {
        return { rows: [], rowCount: 0 };
      }

      if (sql.includes('FROM pg_tables')) {
        return { rows: [{ tablename: 'list_items' }] };
      }

      if (sql.includes('FOR UPDATE')) {
        return { rows: [{ id: 1 }, { id: 2 }, { id: 3 }] };
      }

      return { rows: [], rowCount: 0 };
    });

    const client = {
      query,
      release: mock.fn(),
    };

    const service = createCatalogCleanupService({
      db: asMockDb({
        query,
        connect: async () => client,
      }),
      logger: createMockLogger(),
    });

    await assert.rejects(
      async () => {
        await service.executeCleanup({
          minAgeDays: 30,
          expectedDeleteCount: 2,
        });
      },
      (error) => error.code === 'CATALOG_CLEANUP_STALE_PREVIEW'
    );
  });

  it('deletes locked orphans without TEMP privileges and clears the cover cache', async () => {
    const query = mock.fn(async (sql, params) => {
      assert.doesNotMatch(sql, /CREATE\s+TEMP/i);
      if (sql === 'BEGIN' || sql === 'ROLLBACK' || sql === 'COMMIT') {
        return { rows: [], rowCount: 0 };
      }

      if (sql.includes('FROM pg_tables')) {
        return {
          rows: [{ tablename: 'album_distinct_pairs' }],
        };
      }

      if (sql.includes('FOR UPDATE')) {
        return { rows: [{ id: 42 }] };
      }

      if (sql.includes('DELETE FROM album_distinct_pairs')) {
        assert.deepStrictEqual(params, [[42]]);
        return { rows: [], rowCount: 1 };
      }

      if (sql.includes('SELECT album_id, artist, album')) {
        assert.deepStrictEqual(params[0], [42]);
        return {
          rows: [{ album_id: 'orphan-1', artist: 'Artist', album: 'Album' }],
        };
      }

      if (sql.includes('DELETE FROM albums a')) {
        assert.deepStrictEqual(params, [[42]]);
        return { rows: [], rowCount: 1 };
      }

      return { rows: [], rowCount: 0 };
    });
    const client = { query, release: mock.fn() };
    const coverCache = { clear: mock.fn() };
    const service = createCatalogCleanupService({
      db: asMockDb({
        query,
        connect: async () => client,
      }),
      logger: createMockLogger(),
      coverCache,
    });

    const result = await service.executeCleanup({
      minAgeDays: 30,
      expectedDeleteCount: 1,
    });

    assert.strictEqual(result.deletedAlbums, 1);
    assert.strictEqual(result.deletedDistinctPairs, 1);
    assert.strictEqual(result.sampleDeletedAlbums[0].album_id, 'orphan-1');
    assert.strictEqual(coverCache.clear.mock.calls.length, 1);
  });
});
