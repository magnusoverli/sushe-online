const test = require('node:test');
const assert = require('node:assert');
const {
  stripHtml,
  generateNameVariations,
  createAlbumSummaryService,
  fetchAlbumSummary,
  SUMMARY_SOURCES,
} = require('../services/album-summary.js');

// =============================================================================
// stripHtml tests
// =============================================================================

test('stripHtml should remove basic HTML tags', () => {
  const result = stripHtml('<p>Hello <b>World</b></p>');
  assert.strictEqual(result, 'Hello World');
});

test('stripHtml should remove anchor tags but keep text', () => {
  // Note: stripHtml removes HTML tags but keeps the text content
  // Last.fm-specific "Read more" stripping was removed when switching to Claude
  const html =
    'Album description <a href="https://www.last.fm/music/Artist/Album">Read more on Last.fm</a>';
  const result = stripHtml(html);
  assert.strictEqual(result, 'Album description Read more on Last.fm');
});

test('stripHtml should decode HTML entities', () => {
  const html = '&amp; &lt; &gt; &quot; &#39; &nbsp;';
  const result = stripHtml(html);
  assert.strictEqual(result, '& < > " \'');
});

test('stripHtml should normalize whitespace', () => {
  const html = '  Multiple   spaces   and\n\nnewlines  ';
  const result = stripHtml(html);
  assert.strictEqual(result, 'Multiple spaces and newlines');
});

test('stripHtml should handle empty string', () => {
  assert.strictEqual(stripHtml(''), '');
});

test('stripHtml should handle null/undefined', () => {
  assert.strictEqual(stripHtml(null), '');
  assert.strictEqual(stripHtml(undefined), '');
});

test('stripHtml should handle complex HTML', () => {
  // stripHtml removes tags but preserves all text content
  const html =
    '<div class="wiki-content"><p>This is a <strong>great</strong> album.</p><a href="http://last.fm">Read more on Last.fm</a></div>';
  const result = stripHtml(html);
  assert.strictEqual(result, 'This is a great album.Read more on Last.fm');
});

// =============================================================================
// generateNameVariations tests
// =============================================================================

test('generateNameVariations should return original name', () => {
  const variations = generateNameVariations('OK Computer');
  assert.ok(variations.includes('OK Computer'));
});

test('generateNameVariations should remove "The " prefix', () => {
  const variations = generateNameVariations('The Beatles');
  assert.ok(variations.includes('The Beatles'));
  assert.ok(variations.includes('Beatles'));
});

test('generateNameVariations should remove parenthetical content', () => {
  const variations = generateNameVariations('Abbey Road (Remastered)');
  assert.ok(variations.includes('Abbey Road (Remastered)'));
  assert.ok(variations.includes('Abbey Road'));
});

test('generateNameVariations should normalize smart quotes', () => {
  const variations = generateNameVariations("What's Going On");
  // Should include the original with smart quote
  assert.ok(variations.some((v) => v.includes("'")));
});

test('generateNameVariations should handle multiple variations', () => {
  const variations = generateNameVariations(
    'The Dark Side of the Moon (2011 Remaster)'
  );
  assert.ok(variations.length >= 2);
  assert.ok(variations.includes('The Dark Side of the Moon (2011 Remaster)'));
  assert.ok(variations.some((v) => !v.includes('('))); // Without parentheses
});

test('generateNameVariations should return empty array for empty input', () => {
  assert.deepStrictEqual(generateNameVariations(''), []);
  assert.deepStrictEqual(generateNameVariations(null), []);
  assert.deepStrictEqual(generateNameVariations(undefined), []);
});

test('generateNameVariations should deduplicate', () => {
  const variations = generateNameVariations('Simple Name');
  // Should not have duplicates
  const uniqueSet = new Set(variations);
  assert.strictEqual(variations.length, uniqueSet.size);
});

// =============================================================================
// createAlbumSummaryService tests
// =============================================================================

const { createMockLogger, createMockPool, asMockDb } = require('./helpers');

const testSummaryConfig = { getConfig: async () => ({}) };
const emptySummaryFetcher = async () => ({
  summary: null,
  source: null,
  found: false,
  reason: 'no_results',
});

test('createAlbumSummaryService should throw without db', () => {
  assert.throws(() => {
    createAlbumSummaryService({ logger: createMockLogger() });
  }, /album-summary requires deps\.db/);
});

test('createAlbumSummaryService should create service with pool', () => {
  const service = createAlbumSummaryService({
    db: createMockPool(),
    logger: createMockLogger(),
  });

  assert.ok(service);
  assert.strictEqual(typeof service.fetchAndStoreSummary, 'function');
  assert.strictEqual(typeof service.fetchSummaryAsync, 'function');
  assert.strictEqual(typeof service.getBatchStatus, 'function');
  assert.strictEqual(typeof service.getStats, 'function');
  assert.strictEqual(typeof service.startBatchFetch, 'function');
  assert.strictEqual(typeof service.stopBatchFetch, 'function');
});

for (const [rowCount, action] of [
  [0, 'skips an album claimed by another caller'],
  [1, 'fetches and saves a summary after claiming the album'],
]) {
  test(`fetchSummaryAsync ${action}`, async (t) => {
    const db = createMockPool([
      { rows: [], rowCount },
      { rows: [{ album_id: 'a1', artist: 'Artist', album: 'Title' }] },
      { rows: [], rowCount: 1 },
    ]);
    const fetchSummary = t.mock.fn(async () => ({
      summary: 'New summary',
      source: 'claude',
    }));
    const service = createAlbumSummaryService({
      db,
      logger: createMockLogger(),
      summaryConfig: testSummaryConfig,
      fetchAlbumSummary: fetchSummary,
    });

    service.fetchSummaryAsync('a1');
    await new Promise(setImmediate);

    assert.strictEqual(fetchSummary.mock.callCount(), rowCount);
    assert.strictEqual(db.raw.mock.callCount(), rowCount ? 3 : 1);
    if (rowCount) {
      assert.deepStrictEqual(db.raw.mock.calls[2].arguments[1], [
        'New summary',
        'claude',
        'a1',
      ]);
    }
  });
}

test('getBatchStatus should return null when no job running', () => {
  const service = createAlbumSummaryService({
    db: createMockPool(),
    logger: createMockLogger(),
  });

  const status = service.getBatchStatus();
  assert.strictEqual(status, null);
});

test('one owner lookup and cache pass serve both summary invalidation and publication', async () => {
  let lookups = 0,
    passes = 0;
  const owners = [];
  const service = createAlbumSummaryService({
    logger: createMockLogger(),
    db: {
      raw: async (sql) => {
        if (sql.includes('SELECT DISTINCT l.user_id')) {
          lookups++;
          return { rows: [{ user_id: 'owner' }, { user_id: 'second' }] };
        }
        return { rows: [{ album_id: 'a', artist: 'Artist', album: 'Album' }] };
      },
    },
    responseCache: {
      invalidateMatching: (matches) => {
        passes++;
        assert.equal(matches('GET:/api/lists:owner'), true);
        assert.equal(matches('GET:/api/lists:owner2'), false);
      },
    },
    broadcast: { albumSummaryUpdated: (owner) => owners.push(owner) },
    summaryConfig: { getConfig: async () => ({}) },
    fetchAlbumSummary: async () => ({ summary: 'new', source: 'claude' }),
  });
  await service.fetchAndStoreSummary('a');
  assert.deepEqual([lookups, passes, owners], [1, 1, ['owner', 'second']]);
});

test('getStats should return album statistics', async () => {
  const mockPool = asMockDb({
    query: async () => ({
      rows: [
        {
          total_albums: '100',
          with_summary: '50',
          attempted_no_summary: '20',
          never_attempted: '30',
          from_claude: '50',
        },
      ],
    }),
  });

  const service = createAlbumSummaryService({
    db: mockPool,
    logger: createMockLogger(),
  });

  const stats = await service.getStats();

  assert.strictEqual(stats.totalAlbums, 100);
  assert.strictEqual(stats.withSummary, 50);
  assert.strictEqual(stats.attemptedNoSummary, 20);
  assert.strictEqual(stats.neverAttempted, 30);
  assert.strictEqual(stats.pending, 50); // neverAttempted + attemptedNoSummary
  assert.strictEqual(stats.fromClaude, 50);
});

test('stopBatchFetch should return false when no job running', () => {
  const service = createAlbumSummaryService({
    db: createMockPool(),
    logger: createMockLogger(),
  });

  const stopped = service.stopBatchFetch();
  assert.strictEqual(stopped, false);
});

test('startBatchFetch should throw if already running', async () => {
  let pageCalls = 0;
  const mockPool = asMockDb({
    query: async (query) => {
      if (query.includes('SELECT COUNT(*) AS total')) {
        return {
          rows: [{ total: '1' }],
        };
      }
      // Return albums for the paged query
      if (query.includes('SELECT a.album_id, a.artist, a.album')) {
        return {
          rows:
            pageCalls++ === 0
              ? [{ album_id: 'test1', artist: 'Test', album: 'Album' }]
              : [],
        };
      }
      if (query.includes('SELECT album_id, artist, album FROM albums')) {
        return {
          rows: [{ album_id: 'test1', artist: 'Test', album: 'Album' }],
        };
      }
      return { rows: [] };
    },
  });

  const service = createAlbumSummaryService({
    db: mockPool,
    logger: createMockLogger(),
  });

  // Start first batch job
  await service.startBatchFetch();

  // Try to start another - should throw
  await assert.rejects(async () => {
    await service.startBatchFetch();
  }, /Batch job already running/);

  // Clean up
  service.stopBatchFetch();
});

test('startBatchFetch should freeze batch scope to snapshot start time', async () => {
  const calls = [];

  const mockPool = asMockDb({
    query: async (query, params = []) => {
      calls.push({ query, params });

      if (query.includes('SELECT COUNT(*) AS total')) {
        return {
          rows: [{ total: '1' }],
        };
      }

      if (query.includes('SELECT a.id, a.album_id, a.artist, a.album')) {
        return { rows: [] };
      }

      return { rows: [] };
    },
  });

  const service = createAlbumSummaryService({
    db: mockPool,
    logger: createMockLogger(),
  });

  await service.startBatchFetch();

  const waitUntil = Date.now() + 500;
  while (service.getBatchStatus()?.running && Date.now() < waitUntil) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }

  const countCall = calls.find((call) =>
    call.query.includes('SELECT COUNT(*) AS total')
  );
  const pageCall = calls.find(
    (call) =>
      call.query.includes('SELECT a.id, a.album_id') &&
      call.query.includes('FROM albums a')
  );

  assert.ok(countCall);
  assert.ok(pageCall);
  assert.ok(
    countCall.query.includes('a.created_at <= $1::timestamptz'),
    'count query should include snapshot boundary'
  );
  assert.ok(
    pageCall.query.includes('a.created_at <= $1::timestamptz'),
    'page query should include snapshot boundary'
  );
  assert.ok(countCall.params[0] instanceof Date);
  assert.ok(pageCall.params[0] instanceof Date);
});

test('startBatchFetch should not loop when album_id is null', async () => {
  let pageCalls = 0;
  const fetchedAlbums = [];

  const mockPool = asMockDb({
    query: async (query, params = []) => {
      if (query.includes('SELECT COUNT(*) AS total')) {
        return { rows: [{ total: '2' }] };
      }

      if (query.includes('SELECT a.id, a.album_id, a.artist, a.album')) {
        pageCalls += 1;
        if (pageCalls === 1) {
          return {
            rows: [
              { id: 1, album_id: 'ok-1', artist: 'Artist', album: 'Album' },
              { id: 2, album_id: null, artist: 'Unknown', album: 'Missing ID' },
            ],
          };
        }

        return { rows: [] };
      }

      if (query.includes('SELECT album_id, artist, album FROM albums')) {
        if (params[0] === 'ok-1') {
          return {
            rows: [{ album_id: 'ok-1', artist: 'Artist', album: 'Album' }],
          };
        }

        return { rows: [] };
      }

      if (query.includes('UPDATE albums SET summary')) {
        return { rows: [], rowCount: 1 };
      }

      return { rows: [], rowCount: 0 };
    },
  });

  const service = createAlbumSummaryService({
    db: mockPool,
    logger: createMockLogger(),
    summaryConfig: testSummaryConfig,
    fetchAlbumSummary: async (artist, album) => {
      fetchedAlbums.push([artist, album]);
      return emptySummaryFetcher();
    },
  });

  await service.startBatchFetch();

  const waitUntil = Date.now() + 1000;
  while (service.getBatchStatus()?.running && Date.now() < waitUntil) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  const status = service.getBatchStatus();
  assert.strictEqual(status.running, false);
  assert.strictEqual(status.total, 2);
  assert.strictEqual(status.processed, 2);
  assert.strictEqual(pageCalls, 2);
  assert.deepStrictEqual(fetchedAlbums, [['Artist', 'Album']]);
});

test('fetchAndStoreSummary should return error for missing album', async () => {
  const mockPool = asMockDb({
    query: async () => ({ rows: [] }),
  });

  const service = createAlbumSummaryService({
    db: mockPool,
    logger: createMockLogger(),
  });

  const result = await service.fetchAndStoreSummary('nonexistent');

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, 'Album not found');
});

test('fetchAndStoreSummary invalidates cached lists for album owners', async () => {
  const invalidatedKeys = [];
  const responseCache = {
    invalidate(key) {
      invalidatedKeys.push(key);
    },
  };

  const mockPool = asMockDb({
    query: async (query) => {
      if (query.includes('SELECT album_id, artist, album')) {
        return {
          rows: [{ album_id: 'cache-album', artist: 'Artist', album: 'Album' }],
        };
      }
      if (query.includes('WHERE li.album_id = ANY($1)')) {
        return { rows: [{ user_id: 'user-1' }] };
      }
      return { rows: [], rowCount: 1 };
    },
  });
  const service = createAlbumSummaryService({
    db: mockPool,
    logger: createMockLogger(),
    responseCache,
    summaryConfig: { getConfig: async () => ({}) },
    fetchAlbumSummary: async () => ({
      summary: 'Fresh summary',
      source: 'claude',
    }),
  });

  await service.fetchAndStoreSummary('cache-album');

  assert.deepStrictEqual(invalidatedKeys, [':user-1']);
});

test('fetchAndStoreSummary should skip fetch for empty artist', async () => {
  const mockPool = asMockDb({
    query: async (query, _params) => {
      if (query.includes('SELECT album_id, artist, album')) {
        return {
          rows: [{ album_id: 'test1', artist: '', album: 'Test Album' }],
        };
      }
      if (query.includes('UPDATE albums SET summary_fetched_at')) {
        return { rowCount: 1 };
      }
      return { rows: [] };
    },
  });

  const service = createAlbumSummaryService({
    db: mockPool,
    logger: createMockLogger(),
  });

  const result = await service.fetchAndStoreSummary('test1');

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.hasSummary, false);
  assert.strictEqual(result.skipped, true);
});

test('fetchAndStoreSummary should skip fetch for empty album', async () => {
  const mockPool = asMockDb({
    query: async (query, _params) => {
      if (query.includes('SELECT album_id, artist, album')) {
        return {
          rows: [{ album_id: 'test2', artist: 'Test Artist', album: '' }],
        };
      }
      if (query.includes('UPDATE albums SET summary_fetched_at')) {
        return { rowCount: 1 };
      }
      return { rows: [] };
    },
  });

  const service = createAlbumSummaryService({
    db: mockPool,
    logger: createMockLogger(),
  });

  const result = await service.fetchAndStoreSummary('test2');

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.hasSummary, false);
  assert.strictEqual(result.skipped, true);
});

test('fetchAndStoreSummary should skip fetch for whitespace-only artist', async () => {
  const mockPool = asMockDb({
    query: async (query, _params) => {
      if (query.includes('SELECT album_id, artist, album')) {
        return {
          rows: [{ album_id: 'test3', artist: '   ', album: 'Test Album' }],
        };
      }
      if (query.includes('UPDATE albums SET summary_fetched_at')) {
        return { rowCount: 1 };
      }
      return { rows: [] };
    },
  });

  const service = createAlbumSummaryService({
    db: mockPool,
    logger: createMockLogger(),
  });

  const result = await service.fetchAndStoreSummary('test3');

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.hasSummary, false);
  assert.strictEqual(result.skipped, true);
});

// =============================================================================
// Helper function exports tests
// =============================================================================

test('module should export helper functions for testing', () => {
  const module = require('../services/album-summary.js');

  assert.strictEqual(typeof module.stripHtml, 'function');
  assert.strictEqual(typeof module.generateNameVariations, 'function');
  assert.strictEqual(typeof module.createAlbumSummaryService, 'function');
  assert.strictEqual(typeof module.fetchAlbumSummary, 'function');
  assert.ok(module.SUMMARY_SOURCES);
});

// =============================================================================
// SUMMARY_SOURCES constants tests
// =============================================================================

test('SUMMARY_SOURCES should have claude', () => {
  // Claude is now the only summary source (Last.fm/Wikipedia were removed)
  assert.strictEqual(SUMMARY_SOURCES.CLAUDE, 'claude');
});

// =============================================================================
// fetchAlbumSummary input validation
// =============================================================================

test('fetchAlbumSummary should return not found for empty input', async () => {
  const result = await fetchAlbumSummary('', '');
  assert.strictEqual(result.found, false);
  assert.strictEqual(result.summary, null);
  assert.strictEqual(result.source, null);
});

// =============================================================================
// getStats should include source breakdown
// =============================================================================

test('getStats should return source breakdown', async () => {
  const mockPool = asMockDb({
    query: async () => ({
      rows: [
        {
          total_albums: '100',
          with_summary: '50',
          attempted_no_summary: '20',
          never_attempted: '30',
          from_claude: '50',
        },
      ],
    }),
  });

  const service = createAlbumSummaryService({
    db: mockPool,
    logger: createMockLogger(),
  });

  const stats = await service.getStats();

  assert.strictEqual(stats.totalAlbums, 100);
  assert.strictEqual(stats.withSummary, 50);
  assert.strictEqual(stats.fromClaude, 50);
});

// =============================================================================
// keepExistingOnEmpty — single-album regeneration must not destroy a summary
// =============================================================================

test('keepExistingOnEmpty leaves a stored summary alone when the fetch is empty', async () => {
  const statements = [];
  const mockPool = asMockDb({
    query: async (query) => {
      statements.push(query);
      if (query.includes('SELECT album_id, artist, album')) {
        return {
          rows: [{ album_id: 'keep1', artist: 'Slayer', album: 'Reign' }],
        };
      }
      return { rows: [], rowCount: 1 };
    },
  });

  const service = createAlbumSummaryService({
    db: mockPool,
    logger: createMockLogger(),
    summaryConfig: testSummaryConfig,
    fetchAlbumSummary: emptySummaryFetcher,
  });

  const result = await service.fetchAndStoreSummary('keep1', {
    keepExistingOnEmpty: true,
    skipCacheInvalidation: true,
  });

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.hasSummary, false);

  const wrote = statements.filter((s) => s.includes('UPDATE albums SET'));
  assert.strictEqual(wrote.length, 1, 'expected exactly one write');
  assert.ok(
    !wrote[0].includes('summary = $1'),
    'an empty regeneration must not overwrite the stored summary with null'
  );
  assert.ok(
    wrote[0].includes('summary_fetched_at = NOW()'),
    'the attempt must still be recorded'
  );
});

test('without keepExistingOnEmpty an empty fetch still clears the summary', async () => {
  // The batch path depends on this: there, null is the accurate result.
  const statements = [];
  const mockPool = asMockDb({
    query: async (query) => {
      statements.push(query);
      if (query.includes('SELECT album_id, artist, album')) {
        return {
          rows: [{ album_id: 'clear1', artist: 'Slayer', album: 'Reign' }],
        };
      }
      return { rows: [], rowCount: 1 };
    },
  });

  const service = createAlbumSummaryService({
    db: mockPool,
    logger: createMockLogger(),
    summaryConfig: testSummaryConfig,
    fetchAlbumSummary: emptySummaryFetcher,
  });

  await service.fetchAndStoreSummary('clear1', {
    skipCacheInvalidation: true,
  });

  const wrote = statements.filter((s) => s.includes('UPDATE albums SET'));
  assert.strictEqual(wrote.length, 1);
  assert.ok(
    wrote[0].includes('summary = $1'),
    'batch behaviour must be unchanged'
  );
});
