require('dotenv').config();
const http = require('http');
const express = require('express');
const passport = require('passport');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const path = require('path');
const compression = require('compression');
const multer = require('multer');
const os = require('os');

// ============ CONFIGURATION MODULES ============
const { registerProcessHandlers } = require('./config/process-handlers');
const { configurePassport, invalidateUserCache } = require('./config/passport');
const {
  getAdminCodeState,
  startAdminCodeRotation,
} = require('./config/admin-code');
const {
  createHelmetMiddleware,
  createCorsMiddleware,
} = require('./config/security');
const {
  createSessionMiddleware,
  flashMiddleware,
} = require('./config/session');
const { createCsrfProtection } = require('./middleware/csrf');
const { registerHealthRoutes } = require('./routes/health');
const {
  initializeQueues,
  startSyncServices,
} = require('./config/startup-services');
const { resolveRamAccelerationConfig } = require('./config/ram-acceleration');

// ============ INTERNAL MODULES ============
const logger = require('./utils/logger');
const { errorHandler, notFoundHandler } = require('./middleware/error-handler');
const requestIdMiddleware = require('./middleware/request-id');
const realtimeOrigin = require('./middleware/realtime-origin');
const { createUiVariantMiddleware } = require('./middleware/ui-variant');
const { metricsMiddleware } = require('./utils/metrics');
const {
  createHashedStyleMiddleware,
  staticCacheControl,
} = require('./utils/static-assets');
const { responseCache } = require('./middleware/response-cache');
const { setup: setupWebSocket, broadcast } = require('./utils/websocket');
const { composeForgotPasswordEmail } = require('./utils/forgot-email');
const {
  isValidEmail,
  isValidUsername,
  isValidPassword,
} = require('./utils/validators');
const {
  htmlTemplate,
  registerTemplate,
  loginTemplate,
  forgotPasswordTemplate,
  resetPasswordTemplate,
  invalidTokenTemplate,
  spotifyTemplate,
  extensionAuthTemplate,
} = require('./templates');
const {
  isTokenValid,
  isTokenUsable,
} = require('./services/auth-utils-service');
const { db, dataDir, ready, pool, closePool } = require('./db');
const { createUsersRepository } = require('./db/repositories/users-repository');
const { createAuthService } = require('./services/auth-service');
const { createUserService } = require('./services/user-service');
const { createDuplicateService } = require('./services/duplicate-service');
const { createReidentifyService } = require('./services/reidentify-service');
const { createAlbumCoverCache } = require('./services/album-cover-cache');
const { runRamPrewarm } = require('./services/startup/ram-prewarm');
const {
  sanitizeUser,
  recordActivity: recordActivityBase,
  ensureAuth,
  createEnsureAuthAPI,
  ensureAdmin,
  createRateLimitAdminRequest,
} = require('./middleware/auth');

// ============ EARLY INITIALIZATION ============

const ramAccelerationConfig = resolveRamAccelerationConfig(process.env);
logger.info('RAM acceleration settings resolved', ramAccelerationConfig);
const coverCache = createAlbumCoverCache({
  enabled: ramAccelerationConfig.coverCacheEnabled,
  maxBytes: ramAccelerationConfig.coverCacheMaxBytes,
  maxItems: ramAccelerationConfig.coverCacheMaxItems,
  logger,
});

// Multer upload configuration
const upload = multer({
  storage: multer.diskStorage({
    destination: os.tmpdir(),
    filename: (req, file, cb) => {
      const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
      cb(null, file.fieldname + '-' + unique + '.dump');
    },
  }),
  limits: { fileSize: 1024 * 1024 * 1024 }, // 1GB limit
});

// Start admin code rotation (generates initial code + 5-minute interval)
startAdminCodeRotation();
const adminCodeState = getAdminCodeState();

// Wrapper to record activity through the users repository
function recordActivity(req) {
  recordActivityBase(req, usersRepository);
}

const usersRepository = createUsersRepository({ db });
const authService = createAuthService({
  db,
  usersRepository,
  bcrypt,
  logger,
});
const userService = createUserService({
  db,
  usersRepository,
  logger,
  invalidateUserCache,
});
const duplicateService = createDuplicateService({
  db,
  logger,
  coverCache,
  responseCache,
  getBroadcast: () => app.locals.broadcast,
});
const reidentifyService = createReidentifyService({ db, logger });

// Configure Passport authentication
configurePassport(passport, { authService, bcrypt });

// ============ EXPRESS APP SETUP ============

const app = express();
app.use(require('./utils/outbound-lifecycle').outboundRequestContext);

require('./config/network-trust').configureProxyTrust(app);

// Configure EJS view engine with caching
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');
app.set('view cache', process.env.NODE_ENV === 'production');

// ============ MIDDLEWARE PIPELINE ============

// Security headers (Helmet) with static-asset bypass
app.use(createHelmetMiddleware());

// Public bearer links must never enter the cookie/session, CORS or request-log
// stack. Register them before that stack, including their error responses.
const listeningRoomShareService =
  require('./services/listening-room-share-service').createListeningRoomShareService(
    { db }
  );
require('./routes/listening-room-share')(app, {
  listeningRoomShareService,
  logger,
});

// CORS for browser extension support
app.use(createCorsMiddleware());

// Apply compression for requests above 1KB (before static so assets are compressed too)
app.use(compression({ threshold: 1024 }));

app.use(createHashedStyleMiddleware());

// Static files are built with hashed filenames, so they can be cached
// immutably. Dynamic/API responses get no-store headers below.
app.use(
  express.static('public', {
    maxAge: '1y',
    immutable: true,
    setHeaders: (res) => {
      const cacheControl = staticCacheControl(res.req.path);
      if (cacheControl) res.setHeader('Cache-Control', cacheControl);
    },
  })
);

// Handle .well-known requests (Android Asset Links, iOS Universal Links, etc.)
app.use('/.well-known', (req, res) => {
  if (req.path === '/assetlinks.json') {
    return res.json([]);
  }
  res.status(204).end();
});

// Cache headers for dynamic responses. Existing static files are served (and
// the response ended) by express.static above, so asset-extension paths
// reaching this middleware are misses headed for the 404 handler — never set
// long-lived cache headers on those, or a chunk URL that 404s during a deploy
// window gets cached as permanently missing by browsers.
app.use((req, res, next) => {
  const reqPath = req.path;

  if (reqPath.startsWith('/api/')) {
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      Pragma: 'no-cache',
      Expires: '0',
      'X-Cache-Strategy': 'api-no-cache',
    });
  } else if (reqPath === '/' || !reqPath.includes('.')) {
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      Pragma: 'no-cache',
      Expires: '0',
      'X-Cache-Strategy': 'dynamic-no-cache',
    });
  }

  next();
});

app.use(express.urlencoded({ extended: false, limit: '50mb' }));
app.use(express.json({ limit: '50mb' }));

// Request ID middleware - must be early to ensure all logs have request ID
app.use(requestIdMiddleware());
app.use(realtimeOrigin);

// Prometheus metrics middleware
app.use(metricsMiddleware());

// Health check and metrics routes (kept before session/auth stack for lower overhead)
registerHealthRoutes(app, pool, { ready });

// Session middleware with PostgreSQL store and caching
const sessionMiddleware = createSessionMiddleware(pool);
app.use(sessionMiddleware);

// Custom flash middleware
app.use(flashMiddleware());

// Request logging middleware
app.use(logger.requestLogger());

// Initialize Passport
app.use(passport.initialize());
app.use(passport.session());

// Interface variant (classic / Gothic Precision) for this request, plus the
// device cookie that lets signed-out pages follow the user's choice.
app.use(createUiVariantMiddleware());

// CSRF Protection (must be after session middleware)
const csrfProtection = createCsrfProtection();

// API activity is recorded after ensureAuthAPI selects the request identity.
app.use((req, res, next) => {
  if (!req.path.startsWith('/api/')) recordActivity(req);
  next();
});

// ============ AUTH MIDDLEWARE ============

const { validateExtensionToken } = require('./services/auth-utils-service');

const rateLimitAdminRequest = createRateLimitAdminRequest({
  adminCodeAttempts: adminCodeState.adminCodeAttempts,
  logger,
});

// ============ ROUTE REGISTRATION ============

const authRoutes = require('./routes/auth');
const oauthRoutes = require('./routes/oauth');
const adminRoutes = require('./routes/admin');
const apiRoutes = require('./routes/api/index');
const preferencesRoutes = require('./routes/preferences');
const aggregateListRoutes = require('./routes/aggregate-list');

const ensureAuthAPI = createEnsureAuthAPI({
  authService,
  db,
  validateExtensionToken,
  recordActivity: (req, queryable) => recordActivityBase(req, queryable),
  logger,
  csrfProtection,
});

const deps = {
  htmlTemplate,
  registerTemplate,
  loginTemplate,
  forgotPasswordTemplate,
  resetPasswordTemplate,
  invalidTokenTemplate,
  spotifyTemplate,
  extensionAuthTemplate,
  isTokenValid,
  isTokenUsable,
  csrfProtection,
  ensureAuth: (req, res, next) =>
    ensureAuth(req, res, () => csrfProtection(req, res, next)),
  ensureAuthAPI,
  ensureAdmin,
  rateLimitAdminRequest,
  upload,
  bcrypt,
  crypto,
  nodemailer,
  composeForgotPasswordEmail,
  isValidEmail,
  isValidUsername,
  isValidPassword,
  sanitizeUser,
  adminCodeState,
  dataDir,
  db,
  passport,
  invalidateUserCache,
  authService,
  userService,
  usersRepository,
  duplicateService,
  reidentifyService,
  broadcast,
  ramAccelerationConfig,
  coverCache,
  responseCache,
  listeningRoomShareService,
};

// Application routes
authRoutes(app, deps);
oauthRoutes(app, deps);
const apiServices = apiRoutes(app, deps);
adminRoutes(app, { ...deps, ...apiServices });
preferencesRoutes(app, deps);
const { aggregateList } = aggregateListRoutes(app, deps);

// Store aggregateList instance for use in triggers (e.g., main list updates)
app.locals.aggregateList = aggregateList;

// Icon routes for iOS/Safari compatibility. Add to Home Screen requests
// these well-known names, so serve the icon itself (no redirect a phone can
// cache) with the same short cache as the files under /icons.
const sendIcon = (target) => (req, res) => {
  res.set('Cache-Control', staticCacheControl(target));
  res.sendFile(path.join(__dirname, 'public', target));
};

app.get('/favicon.ico', sendIcon('/icons/ios/32.png'));
app.get('/apple-touch-icon.png', sendIcon('/icons/ios/180.png'));
app.get('/apple-touch-icon-precomposed.png', sendIcon('/icons/ios/180.png'));
app.get('/apple-touch-icon-120x120.png', sendIcon('/icons/ios/120.png'));
app.get('/apple-touch-icon-152x152.png', sendIcon('/icons/ios/152.png'));
app.get('/apple-touch-icon-180x180.png', sendIcon('/icons/ios/180.png'));

// ============ ERROR HANDLING ============

// 404 handler for unmatched routes
app.use(notFoundHandler);

// Centralized error handling middleware
app.use((err, req, res, next) => {
  if (res.headersSent) {
    logger.error('Headers already sent, cannot send error response', {
      error: err.message,
    });
    return;
  }
  errorHandler(err, req, res, next);
});

// ============ SERVER STARTUP ============

const PORT = process.env.PORT || 3000;
const httpServer = http.createServer(app);
// Node closes idle keep-alive connections after 5 s by default. Browsers (iOS
// Safari especially) and reverse proxies keep them longer, and a request sent
// on a socket Node is closing fails with "Load failed" before reaching the app.
// Outlive the usual 60 s proxy/browser idle timeout instead.
const KEEP_ALIVE_TIMEOUT_MS = 65 * 1000;
httpServer.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
// Must exceed keepAliveTimeout, or Node can drop a slow-starting request.
httpServer.headersTimeout = KEEP_ALIVE_TIMEOUT_MS + 1000;

// startSyncServices() is declared as returning a bare `Function`, so the
// handle is typed that loosely here rather than as the async cleanup it is.
/** @type {Function} */
let stopSyncServices = async () => {};
let servicesActivated = false;
function activateServices() {
  if (servicesActivated) return;
  servicesActivated = true;
  initializeQueues(db, { coverCache, responseCache });
  stopSyncServices = startSyncServices(db);
}
if (process.env.RECOVERY_MANAGED === 'true') {
  process.on('message', (message) => {
    if (message === 'activate-services') activateServices();
  });
}

// Register process-level error and signal handlers
registerProcessHandlers({
  closeHttpServer: async () => {
    if (!httpServer.listening) {
      return;
    }

    await /** @type {Promise<void>} */ (
      new Promise((resolve, reject) => {
        httpServer.close((err) => {
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });
      })
    );
  },
  runCleanup: async () => {
    await stopSyncServices();
  },
  closeDatabasePool: async () => {
    await closePool();
  },
});

ready
  .then(async () => {
    const prewarmServices = {
      ...apiServices,
      aggregateList,
    };
    const runPrewarm = (config) =>
      runRamPrewarm({
        db,
        config,
        logger,
        responseCache,
        services: prewarmServices,
      });

    if (ramAccelerationConfig.appPrewarmBlocking) {
      await runPrewarm(ramAccelerationConfig);
    } else {
      if (ramAccelerationConfig.dbPrewarmEnabled) {
        await runPrewarm({
          ...ramAccelerationConfig,
          appPrewarmEnabled: false,
        });
      }

      if (ramAccelerationConfig.appPrewarmEnabled) {
        runPrewarm({
          ...ramAccelerationConfig,
          dbPrewarmEnabled: false,
        }).catch((error) => {
          logger.warn('Background RAM prewarm failed', {
            error: error.message,
          });
        });
      }
    }

    // Initialize background queues
    if (process.env.RECOVERY_MANAGED !== 'true')
      initializeQueues(db, { coverCache, responseCache });

    // Set up WebSocket server with session middleware
    setupWebSocket(httpServer, sessionMiddleware, { authService });
    app.locals.broadcast = broadcast;

    httpServer.listen(
      { port: Number(PORT), host: process.env.APP_LISTEN_HOST },
      () => {
        logger.info('Server started', {
          port: PORT,
          environment: process.env.NODE_ENV || 'development',
          url: `http://localhost:${PORT}`,
          websocket: 'enabled',
        });

        // Start background sync services
        if (process.env.RECOVERY_MANAGED !== 'true') {
          servicesActivated = true;
          stopSyncServices = startSyncServices(db);
        }
      }
    );
  })
  .catch((err) => {
    logger.error('Failed to initialize database', { error: err.message });
    process.exit(1);
  });
