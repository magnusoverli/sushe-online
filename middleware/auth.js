/**
 * Authentication Middleware
 *
 * Provides middleware functions for authentication, authorization, and user management.
 * Follows dependency injection pattern for testability.
 */

/**
 * Sanitize user object for client consumption
 * Removes sensitive fields like password hash
 *
 * @param {Object} user - User object from database
 * @returns {Object|null} - Sanitized user object or null
 */
function sanitizeUser(user) {
  if (!user) return null;
  const { _id, email, username, accentColor, lastSelectedList, role } = user;
  return {
    _id,
    email,
    username,
    accentColor,
    timeFormat: user.timeFormat || '24h',
    dateFormat: user.dateFormat || 'MM/DD/YYYY',
    lastSelectedList,
    role,
    spotifyAuth: !!user.spotifyAuth,
    tidalAuth: !!user.tidalAuth,
    musicService: user.musicService || null,
    columnVisibility: user.columnVisibility || null,
  };
}

/**
 * Record user activity timestamp with debouncing
 * Only updates database if more than ACTIVITY_UPDATE_INTERVAL has passed
 * This dramatically reduces DB writes (from every request to ~once per 5 min)
 *
 * @param {Object} req - Express request object
 * @param {Object} queryable - User-activity queryable/service
 */
const ACTIVITY_UPDATE_INTERVAL = 5 * 60 * 1000; // 5 minutes in milliseconds

function recordActivity(req, queryable) {
  if (!req.user || !queryable) return;

  const now = Date.now();
  // A bearer request must not borrow another account's session debounce or
  // modify its activity timestamp when both credentials arrive together.
  const activitySession = req.authMethod === 'token' ? null : req.session;
  const lastUpdate = activitySession?.lastActivityUpdatedAt || 0;

  // Always update in-memory timestamp for current request context
  req.user.lastActivity = new Date(now);

  // Only write to database if debounce interval has passed
  if (now - lastUpdate > ACTIVITY_UPDATE_INTERVAL) {
    // Update session timestamp (in-memory, no DB write)
    if (activitySession) {
      activitySession.lastActivityUpdatedAt = now;
    }

    // Fire-and-forget DB update using the canonical repository/datastore path.
    if (typeof queryable.updateLastActivity === 'function') {
      queryable.updateLastActivity(req.user._id, new Date(now)).catch(() => {});
    } else if (typeof queryable.raw === 'function') {
      queryable
        .raw('UPDATE users SET last_activity = $1 WHERE _id = $2', [
          new Date(now),
          req.user._id,
        ])
        .catch(() => {});
    }
  }
}

/**
 * Middleware to ensure user is authenticated (session-based)
 * Redirects to /login if not authenticated
 *
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 * @param {Function} next - Next middleware
 */
function ensureAuth(req, res, next) {
  if (req.user || (req.isAuthenticated && req.isAuthenticated())) {
    req.authMethod = 'session';
    return next();
  }
  res.redirect('/login');
}

// Only our own auth middleware can establish that an exact CSRF guard runs
// for every session. Standalone routers can supply unguarded auth functions.
const sessionCsrf = new WeakMap();

function createSessionAuth(csrfProtection) {
  const authenticate = (req, res, next) =>
    ensureAuth(req, res, () => csrfProtection(req, res, next));
  sessionCsrf.set(authenticate, csrfProtection);
  return authenticate;
}

function csrfAfterAuth(authenticate, csrfProtection) {
  if (!csrfProtection || sessionCsrf.get(authenticate) !== csrfProtection) {
    return csrfProtection;
  }
  // API auth skips CSRF on the bearer path. Leave that decision to the guard.
  return (req, res, next) =>
    req.authMethod === 'session' ? next() : csrfProtection(req, res, next);
}

/**
 * Factory to create API authentication middleware
 * Supports both session and bearer token authentication
 *
 * @param {Object} deps - Dependencies
 * @param {Object} deps.authService - Auth service with getUserById
 * @param {import('../db/types').DbFacade} deps.db - Canonical datastore
 * @param {Function} deps.validateExtensionToken - Token validation function
 * @param {Function} deps.recordActivity - Activity recording function
 * @param {Object} deps.logger - Logger instance
 * @param {Function} [deps.csrfProtection] - Session mutation validation
 * @returns {Function} - Express middleware
 */
function createEnsureAuthAPI(deps) {
  const {
    authService,
    db,
    validateExtensionToken,
    recordActivity: recordActivityFn,
    logger,
    csrfProtection,
  } = deps;

  if (!authService) {
    throw new Error('createEnsureAuthAPI requires deps.authService');
  }
  if (!db) {
    throw new Error('createEnsureAuthAPI requires deps.db');
  }

  async function ensureAuthAPI(req, res, next) {
    // Explicit credentials select the API identity. Never fall back to a
    // browser session if the supplied bearer is malformed, expired or revoked.
    const authHeader = req.get('Authorization');
    if (authHeader != null) {
      delete req.user;
      delete req.authMethod;
      const bearer = /^Bearer +(\S+)$/i.exec(authHeader);
      if (!bearer) return res.status(401).json({ error: 'Unauthorized' });

      try {
        const userId = await validateExtensionToken(bearer[1], db);

        if (userId) {
          // Load user and attach to request
          const user = await authService.getUserById(userId);
          if (
            user &&
            (user.approvalStatus == null || user.approvalStatus === 'approved')
          ) {
            req.user = user;
            // Mark this as token-based auth for logging
            req.authMethod = 'token';
            recordActivityFn(req, db);
            return next();
          }
        }
      } catch (error) {
        logger.error('Token validation error in middleware', {
          error: error.message,
        });
      }
    } else if (req.isAuthenticated && req.isAuthenticated()) {
      req.authMethod = 'session';
      recordActivityFn(req, db);
      return csrfProtection ? csrfProtection(req, res, next) : next();
    }

    res.status(401).json({ error: 'Unauthorized' });
  }

  if (csrfProtection) sessionCsrf.set(ensureAuthAPI, csrfProtection);
  return ensureAuthAPI;
}

/**
 * Middleware to ensure user has admin role
 *
 * @param {Object} req - Express request
 * @param {Object} res - Express response
 * @param {Function} next - Next middleware
 */
function ensureAdmin(req, res, next) {
  if (req.user && req.user.role === 'admin') {
    return next();
  }
  res.status(403).send('Access denied');
}

/**
 * Factory to create rate limiting middleware for admin requests
 *
 * @param {Object} deps - Dependencies
 * @param {Map} deps.adminCodeAttempts - Map to track attempts
 * @param {Object} deps.logger - Logger instance
 * @returns {Function} - Express middleware
 */
function createRateLimitAdminRequest(deps) {
  const { adminCodeAttempts, logger } = deps;

  return function rateLimitAdminRequest(req, res, next) {
    const userKey = req.user._id;
    const attempts = adminCodeAttempts.get(userKey) || {
      count: 0,
      firstAttempt: Date.now(),
    };

    // Reset if more than 30 minutes since first attempt
    if (Date.now() - attempts.firstAttempt > 30 * 60 * 1000) {
      attempts.count = 0;
      attempts.firstAttempt = Date.now();
    }

    // Block if too many attempts
    if (attempts.count >= 5) {
      logger.warn('User blocked from admin requests', {
        email: req.user.email,
        reason: 'too many attempts',
      });
      req.flash('error', 'Too many failed attempts. Please wait 30 minutes.');
      return res.redirect('/');
    }

    req.adminAttempts = attempts;
    next();
  };
}

module.exports = {
  sanitizeUser,
  recordActivity,
  ensureAuth,
  createSessionAuth,
  csrfAfterAuth,
  createEnsureAuthAPI,
  ensureAdmin,
  createRateLimitAdminRequest,
};
