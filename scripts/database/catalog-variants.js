const { setImmediate: nextTurn } = require('node:timers/promises');
const { readCandidates } = require('../../db/repositories/album-candidates');
const {
  createAlbumSearchService,
} = require('../../services/search/album-search-service');
const {
  createAvailabilityResolutionJob,
} = require('../../services/availability-resolution-job');
const {
  createCatalogCleanupService,
} = require('../../services/catalog-cleanup');
const { createDuplicateService } = require('../../services/duplicate-service');
const { createAlbumSummaryService } = require('../../services/album-summary');
const { createImageRefetchService } = require('../../services/image-refetch');
const { createBatchUpdate } = require('../../services/album-batch-update');
const {
  publishAlbumMetadataBatch,
} = require('../../services/album-metadata-publisher');
const taxonomy = { schema_version: 1, manual_overrides: {} };

async function searchVariants(db) {
  const search = createAlbumSearchService({ db });
  const optional = ['meta', 'notes', 'tracks'];
  for (let mask = 0; mask < 2 ** optional.length; mask++) {
    const fields = optional.filter((_, i) => mask & (1 << i));
    for (const query of [
      'one',
      'one two',
      'one two three four five six seven eight',
    ])
      await search.searchUserAlbums({ userId: 'user', fields, query });
  }
  await readCandidates(db, null);
  await readCandidates(db, { snapshot: '1:2:', token: 'previous' });
}

async function batchVariants(database, logger) {
  const db = database((sql) =>
    sql.includes('genre_2 FROM albums')
      ? [{ album_id: 'a', album_taxonomy: taxonomy }]
      : []
  );
  const update = createBatchUpdate({
    db,
    logger,
    validateOptionalTextField: () => {},
    normalizeOptionalText: String,
    normalizeCountryValue: String,
  });
  const album = {
    albumId: 'a',
    artist: 'Artist',
    album: 'Title',
    country: 'NO',
    release_date: '2025',
    summary: 'Text',
    summary_source: 'manual',
  };
  await update([album], 'user');
  await update([album, { albumId: 'b', artist: 'Artist' }], 'user');
  await update([{ ...album, genre_1: 'Jazz', genre_2: 'Rock' }], 'user');
  await publishAlbumMetadataBatch({
    db,
    changes: new Map([['a', { patch: {}, taxonomyUpdatedAt: new Date() }]]),
    committedTaxonomy: { album_id: 'a', metadata_version: '1' },
  });
  for (const patch of [
    { artist: 'Artist' },
    { genre_1: 'Jazz', tracks: [], summary: 'Text' },
  ]) {
    const changes = new Map([['a', { patch }]]);
    await publishAlbumMetadataBatch({ db, changes });
    changes.set('b', { patch });
    await publishAlbumMetadataBatch({ db, changes });
    await publishAlbumMetadataBatch({
      db,
      changes: new Map([['a', { patch, taxonomyUpdatedAt: new Date() }]]),
    });
  }
}

// One result followed by an empty page exercises both cursor paths.
function pagedRows() {
  let first = true;
  return (sql) => {
    if (sql.includes('COUNT(*)')) return [{ total: '1' }];
    if (!first || !sql.includes('LIMIT')) return [];
    first = false;
    return [
      {
        id: 1,
        album_id: 'example',
        image_size_bytes: 1024 * 1024,
        has_thumbnail: true,
      },
    ];
  };
}

async function jobVariants(database, logger) {
  const job = createAvailabilityResolutionJob({
    db: database(),
    logger,
    resolution: {},
  });
  for (const all of [true, false]) await job.resolveAll({ all });
  for (const options of [
    {},
    { includeRetries: false },
    { regenerateAll: true },
  ]) {
    const summaries = createAlbumSummaryService({
      db: database(pagedRows()),
      logger,
      fetchAlbumSummary: async () => null,
    });
    await summaries.startBatchFetch(options);
    // The service schedules its worker with setImmediate. All fake IO is synchronous.
    await nextTurn();
    if (summaries.getBatchStatus().running)
      throw new Error('Summary SQL capture incomplete');
  }
  await createImageRefetchService({
    db: database(pagedRows()),
    logger,
    fetchCoverArt: async () => null,
  }).refetchAllImages();
}

async function catalogVariants(database, logger) {
  await searchVariants(database());
  await batchVariants(database, logger);
  await jobVariants(database, logger);
  for (const allTables of [true, false]) {
    const db = database((sql, params) =>
      allTables && sql.includes('FROM pg_tables')
        ? params[0].map((tablename) => ({ tablename }))
        : []
    );
    const cleanup = createCatalogCleanupService({ db, logger });
    await cleanup.getPreview();
    await cleanup.executeCleanup();
  }
  const db = database((sql) =>
    sql.includes('OR album_id = $2')
      ? [
          { album_id: 'keep', album_taxonomy: taxonomy },
          {
            album_id: 'retire',
            album_taxonomy: taxonomy,
            artist: 'Artist',
            album: 'Title',
            genre_1: 'Jazz',
            country: 'NO',
          },
        ]
      : []
  );
  await createDuplicateService({ db, logger }).mergeAlbums('keep', 'retire');
}

module.exports = { catalogVariants };
