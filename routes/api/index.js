/**
 * API Routes Aggregator
 *
 * This module registers all API route modules and provides shared dependencies.
 * It serves as the main entry point for the modular API structure.
 */

const fetch = globalThis.fetch;
const sharp = require('sharp');

// Import queue utilities
const { RequestQueue } = require('../../utils/request-queue');
const { createRateBudget } = require('../../utils/rate-budget');
const { mbFetch } = require('../../utils/mb-queue-singleton');

// Deduplication helpers removed - list_items no longer stores album metadata

// Import other utilities
const { validateYear } = require('../../utils/validators');
const { URLSearchParams } = require('url');
const {
  htmlTemplate,
  forgotPasswordTemplate,
  invalidTokenTemplate,
  resetPasswordTemplate,
} = require('../../templates');

// Import services
const { createPlaylistService } = require('../../services/playlist');
const { createListService } = require('../../services/list-service');
const { createGroupService } = require('../../services/group-service');
const { createAlbumService } = require('../../services/album-service');
const {
  createAlbumTaxonomyService,
} = require('../../services/album-taxonomy-service');
const {
  createAlbumSourceObservationService,
} = require('../../services/album-source-observation-service');
const {
  createExternalIdentityService,
} = require('../../services/external-identity-service');
const { createAlbumCoverCache } = require('../../services/album-cover-cache');
const {
  createArtistImageService,
} = require('../../services/artist-image-service');
const {
  createArtistImagesRepository,
} = require('../../db/repositories/artist-images-repository');
const { createBoundedFetch } = require('../../utils/bounded-fetch');
const { SUSHE_USER_AGENT } = require('../../utils/musicbrainz-helpers');
const {
  createRecommendationService,
} = require('../../services/recommendation-service');
const {
  createAlbumSearchService,
} = require('../../services/search/album-search-service');
const {
  createCommunityListService,
} = require('../../services/community-list-service');
const {
  createServiceAuthMiddleware,
} = require('../../middleware/service-auth');
const {
  getPositionPoints: getPointsForPosition,
} = require('../../utils/scoring');

// Import helpers
const { createHelpers } = require('./_helpers');

// Create queue instances (shared across routes); MusicBrainz traffic rides
// the process-wide queue from utils/mb-queue-singleton
const imageProxyQueue = new RequestQueue(10); // Max 10 concurrent image fetches
const itunesProxyQueue = new RequestQueue(5); // Limit iTunes API concurrency
// Apple allows roughly 20 Search API calls a minute per server, not per user.
const itunesBudget = createRateBudget({
  name: 'iTunes',
  limit: 20,
  windowMs: 60 * 1000,
});

/**
 * Register all API routes
 * @param {Object} app - Express app instance
 * @param {Object} deps - Dependencies from main app
 */
module.exports = (app, deps) => {
  const logger = require('../../utils/logger');
  const {
    cacheConfigs,
    responseCache,
  } = require('../../middleware/response-cache');
  const {
    forgotPasswordRateLimit,
    resetPasswordRateLimit,
    searchRateLimit,
  } = require('../../middleware/rate-limit');
  const { ensureValidSpotifyToken } = require('../../utils/spotify-auth');
  const { ensureValidTidalToken } = require('../../utils/tidal-auth');

  const {
    ensureAuthAPI,
    bcrypt,
    crypto,
    nodemailer,
    composeForgotPasswordEmail,
    csrfProtection,
    db,
    isValidPassword,
    authService,
    userService,
    ramAccelerationConfig,
    listeningRoomShareService,
    coverCache: injectedCoverCache,
  } = deps;

  const coverCache =
    injectedCoverCache ||
    createAlbumCoverCache({
      enabled: ramAccelerationConfig?.coverCacheEnabled === true,
      maxBytes: ramAccelerationConfig?.coverCacheMaxBytes,
      maxItems: ramAccelerationConfig?.coverCacheMaxItems,
      logger,
    });

  // Create helper functions
  const helpers = createHelpers({
    db,
    logger,
    responseCache,
    app,
    crypto,
    coverCache,
  });
  const {
    registerListMutationPublisher,
  } = require('../../services/list/transaction');
  const {
    createListMutationPublisher,
  } = require('../../services/list/mutation-publisher');
  registerListMutationPublisher(
    db,
    createListMutationPublisher({
      responseCache,
      triggerAggregateListRecompute: helpers.triggerAggregateListRecompute,
      getBroadcast: () => app.locals.broadcast,
      logger,
    })
  );

  // Create service auth middleware
  const { requireSpotifyAuth, requireTidalAuth } = createServiceAuthMiddleware({
    ensureValidSpotifyToken,
    ensureValidTidalToken,
    userService,
    logger,
  });

  // Create playlist service
  const playlistService = createPlaylistService({ logger, db });

  const albumTaxonomyService = createAlbumTaxonomyService({ db, logger });
  const sourceObservationService = createAlbumSourceObservationService({
    albumTaxonomyService,
    logger,
  });

  // Create list service
  const listService = createListService({
    db,
    logger,
    crypto,
    validateYear,
    helpers,
    getPointsForPosition,
    sourceObservationService,
  });

  // Create group service
  const groupService = createGroupService({
    db,
    logger,
    crypto,
    findOrCreateYearGroup: helpers.findOrCreateYearGroup,
    findOrCreateUncategorizedGroup: helpers.findOrCreateUncategorizedGroup,
    deleteGroupIfEmptyAutoGroup: helpers.deleteGroupIfEmptyAutoGroup,
  });

  // Create album service
  const albumService = createAlbumService({
    db,
    logger,
    responseCache,
    coverCache,
    upsertAlbumRecord: helpers.upsertAlbumRecord,
    albumTaxonomyService,
    sourceObservationService,
  });

  const externalIdentityService = createExternalIdentityService({
    db,
    logger,
  });

  // Create recommendation service
  const recommendationService = createRecommendationService({
    db,
    logger,
    crypto,
    upsertAlbumRecord: helpers.upsertAlbumRecord,
  });

  const artistImageService = createArtistImageService({
    repository: createArtistImagesRepository(db),
    fetch: createBoundedFetch({ fetch }),
    mbFetch,
    userAgent: SUSHE_USER_AGENT,
    logger,
  });

  // Create album search service (cross-list substring search)
  const searchService = createAlbumSearchService({ db, logger });
  const communityListService = createCommunityListService({ db });

  // Shared dependencies for all route modules
  const sharedDeps = {
    // Core dependencies
    app,
    db,
    logger,
    crypto,
    bcrypt,
    nodemailer,

    // Middleware
    ensureAuthAPI,
    csrfProtection,
    cacheConfigs,
    responseCache,
    forgotPasswordRateLimit,
    resetPasswordRateLimit,
    searchRateLimit,
    requireSpotifyAuth,
    requireTidalAuth,

    // Token validation
    ensureValidSpotifyToken,
    ensureValidTidalToken,

    // Services
    playlistService,
    listService,
    listeningRoomShareService,
    groupService,
    albumService,
    sourceObservationService,
    recommendationService,
    searchService,
    artistImageService,
    communityListService,
    externalIdentityService,
    coverCache,
    authService,
    userService,

    // Helpers
    helpers,
    getPointsForPosition,

    // Utilities
    fetch,
    sharp,
    mbFetch,
    imageProxyQueue,
    itunesProxyQueue,
    itunesBudget,
    validateYear,
    URLSearchParams,

    // Templates
    htmlTemplate,
    forgotPasswordTemplate,
    invalidTokenTemplate,
    resetPasswordTemplate,
    composeForgotPasswordEmail,
    isValidPassword,
  };

  // Register all route modules
  require('./bootstrap')(app, sharedDeps);
  require('./albums')(app, sharedDeps);
  require('./groups')(app, sharedDeps);
  require('./lists')(app, sharedDeps);
  require('./listening-room-shares')(app, sharedDeps);
  require('./search')(app, sharedDeps);
  require('./track-picks')(app, sharedDeps);
  require('./password-reset')(app, sharedDeps);
  require('./proxies')(app, sharedDeps);
  require('./artist-images')(app, sharedDeps);
  require('./spotify')(app, sharedDeps);
  require('./tidal')(app, sharedDeps);
  require('./qobuz')(app, sharedDeps);
  require('./playlists')(app, sharedDeps);
  require('./telegram')(app, sharedDeps);
  require('./user')(app, sharedDeps);
  require('./recommendations')(app, sharedDeps);
  require('./community')(app, sharedDeps);

  logger.info('API routes initialized (modular structure)');
  return {
    albumService,
    coverCache,
    groupService,
    listService,
    invalidateListCaches: helpers.invalidateListCaches,
    recommendationService,
  };
};
