const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
  createUserPreferences,
} = require('../services/user-preferences-service.js');
const { POSITION_POINTS, getPositionPoints } = require('../utils/scoring.js');
const {
  normalizeArtistName,
  normalizeAlbumName,
  normalizeGenre,
  artistNamesMatch,
} = require('../utils/normalization.js');
const { createMockLogger, createMockPool } = require('./helpers');

// =============================================================================
// POSITION_POINTS tests
// =============================================================================

describe('POSITION_POINTS', () => {
  it('should have correct points for position 1', () => {
    assert.strictEqual(POSITION_POINTS[1], 60);
  });

  it('should have correct points for position 10', () => {
    assert.strictEqual(POSITION_POINTS[10], 32);
  });

  it('should have correct points for position 20', () => {
    assert.strictEqual(POSITION_POINTS[20], 21);
  });

  it('should have correct points for position 40', () => {
    assert.strictEqual(POSITION_POINTS[40], 1);
  });

  it('should have 40 positions defined', () => {
    assert.strictEqual(Object.keys(POSITION_POINTS).length, 40);
  });
});

describe('getPositionPoints', () => {
  it('should return correct points for valid positions', () => {
    assert.strictEqual(getPositionPoints(1), 60);
    assert.strictEqual(getPositionPoints(5), 43);
    assert.strictEqual(getPositionPoints(15), 26);
  });

  it('should return 0 for positions beyond 40', () => {
    assert.strictEqual(getPositionPoints(41), 0);
    assert.strictEqual(getPositionPoints(100), 0);
  });

  it('should return 0 for invalid positions', () => {
    assert.strictEqual(getPositionPoints(0), 0);
    assert.strictEqual(getPositionPoints(-1), 0);
  });
});

// =============================================================================
// aggregateFromLists tests
// =============================================================================

describe('aggregateFromLists', () => {
  it('should throw at construction if db is not provided', () => {
    const logger = createMockLogger();
    assert.throws(
      () => createUserPreferences({ logger }),
      /user-preferences requires deps\.db/
    );
  });

  it('should return empty results for user with no albums', async () => {
    const logger = createMockLogger();
    const pool = createMockPool([{ rows: [] }]);
    const { aggregateFromLists } = createUserPreferences({ logger, db: pool });

    const result = await aggregateFromLists('user123');

    assert.deepStrictEqual(result, {
      topGenres: [],
      topArtists: [],
      topCountries: [],
      totalAlbums: 0,
    });
  });

  it('uses constant SQL with a bound param for mainOnly (no per-call text variation)', async () => {
    const logger = createMockLogger();
    const poolAll = createMockPool([{ rows: [] }]);
    const poolMain = createMockPool([{ rows: [] }]);

    await createUserPreferences({ logger, db: poolAll }).aggregateFromLists(
      'u'
    );
    await createUserPreferences({
      logger,
      db: poolMain,
    }).aggregateFromLists('u', { mainOnly: true });

    const [sqlAll, paramsAll] = poolAll.raw.mock.calls[0].arguments;
    const [sqlMain, paramsMain] = poolMain.raw.mock.calls[0].arguments;

    // The prepared-statement text must be identical regardless of mainOnly so
    // the fixed statement name never binds to two different SQL strings; the
    // filter rides a bound parameter instead of being interpolated.
    assert.strictEqual(sqlAll, sqlMain);
    assert.strictEqual(paramsAll[1], false);
    assert.strictEqual(paramsMain[1], true);
  });

  it('should aggregate artists correctly', async () => {
    const logger = createMockLogger();
    const pool = createMockPool([
      {
        rows: [
          {
            position: 1,
            artist: 'Artist A',
            country: null,
            genre_1: null,
            genre_2: null,
          },
          {
            position: 2,
            artist: 'Artist B',
            country: null,
            genre_1: null,
            genre_2: null,
          },
          {
            position: 3,
            artist: 'Artist A',
            country: null,
            genre_1: null,
            genre_2: null,
          },
        ],
      },
    ]);
    const { aggregateFromLists } = createUserPreferences({ logger, db: pool });

    const result = await aggregateFromLists('user123');

    assert.strictEqual(result.totalAlbums, 3);
    assert.strictEqual(result.topArtists.length, 2);
    // Artist A: pos 1 (60) + pos 3 (50) = 110 points, count 2
    // Artist B: pos 2 (54) = 54 points, count 1
    assert.strictEqual(result.topArtists[0].name, 'Artist A');
    assert.strictEqual(result.topArtists[0].count, 2);
    assert.strictEqual(result.topArtists[0].points, 110);
    assert.strictEqual(result.topArtists[1].name, 'Artist B');
    assert.strictEqual(result.topArtists[1].points, 54);
  });

  it('should aggregate genres correctly (both genre_1 and genre_2)', async () => {
    const logger = createMockLogger();
    const pool = createMockPool([
      {
        rows: [
          {
            position: 1,
            artist: null,
            country: null,
            genre_1: 'Rock',
            genre_2: 'Metal',
          },
          {
            position: 2,
            artist: null,
            country: null,
            genre_1: 'Rock',
            genre_2: null,
          },
          {
            position: 3,
            artist: null,
            country: null,
            genre_1: 'Jazz',
            genre_2: 'Rock',
          },
        ],
      },
    ]);
    const { aggregateFromLists } = createUserPreferences({ logger, db: pool });

    const result = await aggregateFromLists('user123');

    // Rock: pos 1 (60) + pos 2 (54) + pos 3 (50) = 164 points, count 3
    // Metal: pos 1 (60) = 60 points, count 1
    // Jazz: pos 3 (50) = 50 points, count 1
    assert.strictEqual(result.topGenres[0].name, 'Rock');
    assert.strictEqual(result.topGenres[0].count, 3);
    assert.strictEqual(result.topGenres[0].points, 164);
  });

  it('should aggregate countries correctly', async () => {
    const logger = createMockLogger();
    const pool = createMockPool([
      {
        rows: [
          {
            position: 1,
            artist: null,
            country: 'USA',
            genre_1: null,
            genre_2: null,
          },
          {
            position: 2,
            artist: null,
            country: 'UK',
            genre_1: null,
            genre_2: null,
          },
          {
            position: 3,
            artist: null,
            country: 'USA',
            genre_1: null,
            genre_2: null,
          },
        ],
      },
    ]);
    const { aggregateFromLists } = createUserPreferences({ logger, db: pool });

    const result = await aggregateFromLists('user123');

    assert.strictEqual(result.topCountries[0].name, 'USA');
    assert.strictEqual(result.topCountries[0].count, 2);
    assert.strictEqual(result.topCountries[0].points, 110); // 60 + 50
  });

  it('should handle case-insensitive aggregation', async () => {
    const logger = createMockLogger();
    const pool = createMockPool([
      {
        rows: [
          {
            position: 1,
            artist: 'The Beatles',
            country: null,
            genre_1: null,
            genre_2: null,
          },
          {
            position: 2,
            artist: 'THE BEATLES',
            country: null,
            genre_1: null,
            genre_2: null,
          },
          {
            position: 3,
            artist: 'the beatles',
            country: null,
            genre_1: null,
            genre_2: null,
          },
        ],
      },
    ]);
    const { aggregateFromLists } = createUserPreferences({ logger, db: pool });

    const result = await aggregateFromLists('user123');

    // Should combine all as one artist
    assert.strictEqual(result.topArtists.length, 1);
    assert.strictEqual(result.topArtists[0].count, 3);
  });

  it('should respect limit option', async () => {
    const logger = createMockLogger();
    const rows = [];
    for (let i = 1; i <= 100; i++) {
      rows.push({
        position: i,
        artist: `Artist ${i}`,
        country: null,
        genre_1: null,
        genre_2: null,
      });
    }
    const pool = createMockPool([{ rows }]);
    const { aggregateFromLists } = createUserPreferences({ logger, db: pool });

    const result = await aggregateFromLists('user123', { limit: 10 });

    assert.strictEqual(result.topArtists.length, 10);
  });

  it('should include mainOnly filter in query when specified', async () => {
    const logger = createMockLogger();
    const pool = createMockPool([{ rows: [] }]);
    const { aggregateFromLists } = createUserPreferences({ logger, db: pool });

    await aggregateFromLists('user123', { mainOnly: true });

    const queryCall = pool.query.mock.calls[0];
    assert.ok(queryCall.arguments[0].includes('is_main = true'));
  });
});

// =============================================================================
// calculateAffinity tests
// =============================================================================

describe('calculateAffinity', () => {
  it('should handle internal data only', () => {
    const { calculateAffinity } = createUserPreferences({
      db: { raw: () => ({ rows: [] }) },
    });

    const internalData = {
      topArtists: [
        { name: 'Artist A', count: 5, points: 200 },
        { name: 'Artist B', count: 3, points: 100 },
      ],
      topGenres: [
        { name: 'Rock', count: 10, points: 300 },
        { name: 'Metal', count: 5, points: 150 },
      ],
    };

    const result = calculateAffinity(internalData);

    assert.ok(result.artistAffinity.length > 0);
    assert.ok(result.genreAffinity.length > 0);
    assert.strictEqual(result.artistAffinity[0].name, 'Artist A');
    assert.ok(result.artistAffinity[0].sources.includes('internal'));
  });

  it('should combine internal and Spotify data', () => {
    const { calculateAffinity } = createUserPreferences({
      db: { raw: () => ({ rows: [] }) },
    });

    const internalData = {
      topArtists: [{ name: 'Artist A', count: 5, points: 200 }],
      topGenres: [{ name: 'Rock', count: 10, points: 300 }],
    };

    const spotifyData = {
      short_term: [{ name: 'Artist A', genres: ['rock', 'alternative'] }],
      medium_term: [{ name: 'Artist B', genres: ['pop'] }],
      long_term: [],
    };

    const result = calculateAffinity(internalData, spotifyData);

    // Artist A should have both sources
    const artistA = result.artistAffinity.find(
      (a) => a.name.toLowerCase() === 'artist a'
    );
    assert.ok(artistA);
    assert.ok(artistA.sources.includes('internal'));
    assert.ok(artistA.sources.includes('spotify'));
  });

  it('should normalize weights when not all sources present', () => {
    const { calculateAffinity } = createUserPreferences({
      db: { raw: () => ({ rows: [] }) },
    });

    const internalData = {
      topArtists: [{ name: 'Artist A', count: 5, points: 200 }],
      topGenres: [],
    };

    const result = calculateAffinity(internalData);

    // Score should be normalized to 1.0 since internal is only source
    assert.strictEqual(result.artistAffinity[0].score, 1);
  });

  it('should return country affinity from internal data', () => {
    const { calculateAffinity } = createUserPreferences({
      db: { raw: () => ({ rows: [] }) },
    });

    const internalData = {
      topArtists: [],
      topGenres: [],
      topCountries: [
        { name: 'Norway', count: 10, points: 200 },
        { name: 'Sweden', count: 5, points: 100 },
      ],
    };

    const result = calculateAffinity(internalData);

    assert.ok(result.countryAffinity);
    assert.strictEqual(result.countryAffinity.length, 2);
    assert.strictEqual(result.countryAffinity[0].name, 'Norway');
    assert.strictEqual(result.countryAffinity[0].score, 1); // Normalized to max
  });

  it('should extract genres from Spotify artist data', () => {
    const { calculateAffinity } = createUserPreferences({
      db: { raw: () => ({ rows: [] }) },
    });

    const spotifyData = {
      short_term: [
        { name: 'Artist A', genres: ['rock', 'alternative rock'] },
        { name: 'Artist B', genres: ['rock', 'indie'] },
      ],
      medium_term: [],
      long_term: [],
    };

    const result = calculateAffinity(
      { topArtists: [], topGenres: [] },
      spotifyData
    );

    // Rock should be most common
    const rock = result.genreAffinity.find((g) => g.name === 'rock');
    assert.ok(rock);
    assert.ok(rock.sources.includes('spotify'));
  });

  it('should limit results to 100 items', () => {
    const { calculateAffinity } = createUserPreferences({
      db: { raw: () => ({ rows: [] }) },
    });

    const topArtists = [];
    for (let i = 0; i < 150; i++) {
      topArtists.push({ name: `Artist ${i}`, count: 1, points: 150 - i });
    }

    const result = calculateAffinity({ topArtists, topGenres: [] });

    assert.ok(result.artistAffinity.length <= 100);
  });
});

// =============================================================================
// savePreferences tests
// =============================================================================

describe('savePreferences', () => {
  it('should throw at construction if db is not provided', () => {
    const logger = createMockLogger();
    assert.throws(
      () => createUserPreferences({ logger }),
      /user-preferences requires deps\.db/
    );
  });

  it('should execute upsert query with correct parameters', async () => {
    const logger = createMockLogger();
    const pool = createMockPool([{ rows: [{ id: 1, user_id: 'user123' }] }]);
    const { savePreferences } = createUserPreferences({ logger, db: pool });

    const data = {
      topGenres: [{ name: 'Rock', count: 10 }],
      topArtists: [{ name: 'Artist A', count: 5 }],
      totalAlbums: 50,
    };

    await savePreferences('user123', data);

    assert.strictEqual(pool.query.mock.calls.length, 1);
    const [query, params] = pool.query.mock.calls[0].arguments;
    assert.ok(query.includes('INSERT INTO user_preferences'));
    assert.ok(query.includes('ON CONFLICT (user_id) DO UPDATE'));
    assert.strictEqual(params[0], 'user123');
  });

  it('should handle Spotify data', async () => {
    const logger = createMockLogger();
    const pool = createMockPool([{ rows: [{ id: 1 }] }]);
    const { savePreferences } = createUserPreferences({ logger, db: pool });

    const data = {
      spotifyTopArtists: [{ name: 'Artist' }],
      spotifySyncedAt: new Date(),
    };

    await savePreferences('user123', data);

    const params = pool.query.mock.calls[0].arguments[1];
    assert.ok(params[5]); // spotifyTopArtists should be set
    assert.ok(params[8]); // spotifySyncedAt should be set
  });

  it('should handle country affinity', async () => {
    const logger = createMockLogger();
    const pool = createMockPool([{ rows: [{ id: 1 }] }]);
    const { savePreferences } = createUserPreferences({ logger, db: pool });

    const data = {
      countryAffinity: [
        { name: 'Norway', score: 1, count: 10 },
        { name: 'Sweden', score: 0.5, count: 5 },
      ],
    };

    await savePreferences('user123', data);

    const params = pool.query.mock.calls[0].arguments[1];
    assert.ok(params[11]); // countryAffinity should be serialized
  });
});

// =============================================================================
// getPreferences tests
// =============================================================================

describe('getPreferences', () => {
  it('should throw at construction if db is not provided', () => {
    const logger = createMockLogger();
    assert.throws(
      () => createUserPreferences({ logger }),
      /user-preferences requires deps\.db/
    );
  });

  it('should return preferences if found', async () => {
    const logger = createMockLogger();
    const prefs = {
      user_id: 'user123',
      top_genres: [{ name: 'Rock' }],
      total_albums: 50,
    };
    const pool = createMockPool([{ rows: [prefs] }]);
    const { getPreferences } = createUserPreferences({ logger, db: pool });

    const result = await getPreferences('user123');

    assert.deepStrictEqual(result, prefs);
  });

  it('should return null if not found', async () => {
    const logger = createMockLogger();
    const pool = createMockPool([{ rows: [] }]);
    const { getPreferences } = createUserPreferences({ logger, db: pool });

    const result = await getPreferences('user123');

    assert.strictEqual(result, null);
  });
});

// =============================================================================
// checkRefreshNeeded tests
// =============================================================================

describe('checkRefreshNeeded', () => {
  it('should return all true if no preferences exist', async () => {
    const logger = createMockLogger();
    const pool = createMockPool([{ rows: [] }]);
    const { checkRefreshNeeded } = createUserPreferences({ logger, db: pool });

    const result = await checkRefreshNeeded('user123');

    assert.deepStrictEqual(result, {
      needsInternalRefresh: true,
      needsSpotifyRefresh: true,
    });
  });

  it('should return false for recently updated data', async () => {
    const logger = createMockLogger();
    const now = new Date();
    const prefs = {
      updated_at: now,
      spotify_synced_at: now,
    };
    const pool = createMockPool([{ rows: [prefs] }]);
    const { checkRefreshNeeded } = createUserPreferences({ logger, db: pool });

    const result = await checkRefreshNeeded('user123');

    assert.strictEqual(result.needsInternalRefresh, false);
    assert.strictEqual(result.needsSpotifyRefresh, false);
  });

  it('should return true for stale data', async () => {
    const logger = createMockLogger();
    const oldDate = new Date(Date.now() - 48 * 60 * 60 * 1000); // 48 hours ago
    const prefs = {
      updated_at: oldDate,
      spotify_synced_at: oldDate,
    };
    const pool = createMockPool([{ rows: [prefs] }]);
    const { checkRefreshNeeded } = createUserPreferences({ logger, db: pool });

    const result = await checkRefreshNeeded('user123');

    assert.strictEqual(result.needsInternalRefresh, true);
    assert.strictEqual(result.needsSpotifyRefresh, true);
  });

  it('should respect custom maxAgeMs', async () => {
    const logger = createMockLogger();
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const prefs = {
      updated_at: oneHourAgo,
      spotify_synced_at: oneHourAgo,
    };
    const pool = createMockPool([{ rows: [prefs] }]);
    const { checkRefreshNeeded } = createUserPreferences({ logger, db: pool });

    // With 30 minute max age, should need refresh
    const result = await checkRefreshNeeded('user123', 30 * 60 * 1000);

    assert.strictEqual(result.needsInternalRefresh, true);
  });

  it('should handle missing sync timestamps', async () => {
    const logger = createMockLogger();
    const prefs = {
      updated_at: new Date(),
      spotify_synced_at: null,
    };
    const pool = createMockPool([{ rows: [prefs] }]);
    const { checkRefreshNeeded } = createUserPreferences({ logger, db: pool });

    const result = await checkRefreshNeeded('user123');

    assert.strictEqual(result.needsInternalRefresh, false);
    assert.strictEqual(result.needsSpotifyRefresh, true); // null = stale
  });
});

// =============================================================================
// Artist Name Normalization tests
// =============================================================================

describe('normalizeArtistName', () => {
  it('should lowercase and trim', () => {
    assert.strictEqual(normalizeArtistName('  Artist Name  '), 'artist name');
  });

  it('should remove "the" prefix', () => {
    assert.strictEqual(normalizeArtistName('The Beatles'), 'beatles');
    assert.strictEqual(normalizeArtistName('THE SMITHS'), 'smiths');
  });

  it('should remove parenthetical suffixes', () => {
    assert.strictEqual(normalizeArtistName('Sunn O))) (US)'), 'sunn o)))');
    assert.strictEqual(normalizeArtistName('Death (band)'), 'death');
  });

  it('should remove bracket suffixes', () => {
    assert.strictEqual(normalizeArtistName('Low [USA]'), 'low');
  });

  it('should normalize apostrophes', () => {
    assert.strictEqual(
      normalizeArtistName("Guns N' Roses"),
      normalizeArtistName("Guns N' Roses")
    );
  });

  it('should remove diacritics', () => {
    assert.strictEqual(normalizeArtistName('Björk'), 'bjork');
    assert.strictEqual(normalizeArtistName('Sigur Rós'), 'sigur ros');
    assert.strictEqual(normalizeArtistName('Motörhead'), 'motorhead');
  });

  it('should normalize whitespace', () => {
    assert.strictEqual(normalizeArtistName('Artist   Name'), 'artist name');
  });

  it('should convert ellipsis (…) to three periods for consistent matching', () => {
    // Unicode ellipsis (U+2026) should become three periods and then be stripped
    assert.strictEqual(normalizeArtistName('…and Oceans'), 'and oceans');
    // Three periods should also be stripped (same result)
    assert.strictEqual(normalizeArtistName('...and Oceans'), 'and oceans');
    // Both should normalize to the same value
    assert.strictEqual(
      normalizeArtistName('…and Oceans'),
      normalizeArtistName('...and Oceans')
    );
    // Ellipsis in middle of name
    assert.strictEqual(normalizeArtistName('Artist…Name'), 'artistname');
  });

  it('should handle empty/null input', () => {
    assert.strictEqual(normalizeArtistName(''), '');
    assert.strictEqual(normalizeArtistName(null), '');
    assert.strictEqual(normalizeArtistName(undefined), '');
  });
});

describe('normalizeAlbumName', () => {
  it('should lowercase and trim', () => {
    assert.strictEqual(normalizeAlbumName('  Album Name  '), 'album name');
  });

  it('should remove "the" prefix', () => {
    assert.strictEqual(normalizeAlbumName('The Wall'), 'wall');
  });

  it('should remove parenthetical suffixes', () => {
    // Example: edition suffixes or remaster notes
    assert.strictEqual(
      normalizeAlbumName('In Rainbows (Deluxe Edition)'),
      'in rainbows'
    );
  });

  it('should remove bracket suffixes', () => {
    assert.strictEqual(
      normalizeAlbumName('Nevermind [Remastered]'),
      'nevermind'
    );
  });

  it('should remove diacritics', () => {
    assert.strictEqual(normalizeAlbumName('Björk - Debut'), 'bjork - debut');
  });

  it('should normalize whitespace', () => {
    assert.strictEqual(normalizeAlbumName('Album   Name'), 'album name');
  });

  it('should handle empty/null input', () => {
    assert.strictEqual(normalizeAlbumName(''), '');
    assert.strictEqual(normalizeAlbumName(null), '');
    assert.strictEqual(normalizeAlbumName(undefined), '');
  });

  it('should convert ellipsis (…) to three periods for consistent matching', () => {
    // Unicode ellipsis should become three periods and then be stripped
    assert.strictEqual(normalizeAlbumName('…And Beyond'), 'and beyond');
    assert.strictEqual(normalizeAlbumName('...And Beyond'), 'and beyond');
    // Both should normalize to the same value
    assert.strictEqual(
      normalizeAlbumName('…And Beyond'),
      normalizeAlbumName('...And Beyond')
    );
  });
});

describe('normalizeGenre', () => {
  it('should lowercase and trim', () => {
    assert.strictEqual(normalizeGenre('  Black Metal  '), 'black metal');
  });

  it('should normalize hyphens to spaces', () => {
    assert.strictEqual(normalizeGenre('death-metal'), 'death metal');
    assert.strictEqual(normalizeGenre('post_punk'), 'post punk');
  });

  it('should normalize whitespace', () => {
    assert.strictEqual(normalizeGenre('indie   rock'), 'indie rock');
  });
});

describe('artistNamesMatch', () => {
  it('should match identical names', () => {
    assert.strictEqual(artistNamesMatch('The Beatles', 'The Beatles'), true);
  });

  it('should match case-insensitive', () => {
    assert.strictEqual(artistNamesMatch('METALLICA', 'metallica'), true);
  });

  it('should match with/without "the" prefix', () => {
    assert.strictEqual(artistNamesMatch('The Smiths', 'Smiths'), true);
  });

  it('should match with/without parenthetical', () => {
    assert.strictEqual(artistNamesMatch('Death (band)', 'Death'), true);
  });

  it('should not match different artists', () => {
    assert.strictEqual(artistNamesMatch('Metallica', 'Megadeth'), false);
  });
});
