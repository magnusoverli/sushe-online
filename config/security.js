/**
 * Security Configuration
 *
 * Configures Helmet security headers and CORS middleware.
 */

// helmet's .d.cts declares the callable as an ESM default export, so the type
// of `require('helmet')` is the namespace rather than the function. At runtime
// the package sets `module.exports = exports.default`, i.e. the callable — the
// cast just restores that.
const helmet =
  /** @type {typeof import('helmet').default} */
  (/** @type {unknown} */ (require('helmet')));
const cors = require('cors');
const {
  isAllowedOrigin,
  createOriginPolicyFromEnv,
} = require('../utils/origin-policy');

/**
 * Create Helmet security middleware with static-asset bypass optimization.
 */
function createHelmetMiddleware({
  cspReportUri = process.env.CSP_REPORT_ONLY_URI,
} = {}) {
  /** @type {import('helmet').HelmetOptions} */
  const helmetConfig = {
    contentSecurityPolicy: cspReportUri
      ? {
          reportOnly: true,
          useDefaults: false,
          directives: {
            // Observe scripts first; don't report unrelated image/font requests.
            defaultSrc:
              helmet.contentSecurityPolicy.dangerouslyDisableDefaultSrc,
            scriptSrc: ["'self'"],
            objectSrc: ["'none'"],
            baseUri: ["'self'"],
            reportUri: [cspReportUri],
          },
        }
      : false,

    // HTTP Strict Transport Security (HSTS)
    // Only enabled in production when behind HTTPS
    strictTransportSecurity:
      process.env.NODE_ENV === 'production' &&
      process.env.ENABLE_HSTS === 'true'
        ? {
            maxAge: 31536000, // 1 year in seconds
            includeSubDomains: true,
            preload: true,
          }
        : false,

    // Referrer Policy - balance between privacy and functionality
    referrerPolicy: {
      policy: 'strict-origin-when-cross-origin',
    },

    // No Permissions-Policy header: Helmet has no `permissionsPolicy` option
    // (it never sets that header), so nothing is emitted and no browser
    // warnings about experimental features can occur.

    // Cross-Origin policies
    crossOriginEmbedderPolicy: false, // Keep disabled for external resources
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' }, // Allow OAuth popups
    crossOriginResourcePolicy: { policy: 'cross-origin' }, // Allow external resources
  };

  const helmetHandler = helmet(helmetConfig);

  // Apply security headers with performance optimization for static assets
  return (req, res, next) => {
    // Skip heavy security middleware for static assets
    if (
      req.path.startsWith('/styles/') ||
      req.path.startsWith('/js/') ||
      req.path.startsWith('/icons/') ||
      req.path.endsWith('.css') ||
      req.path.endsWith('.js') ||
      req.path.endsWith('.png') ||
      req.path.endsWith('.ico')
    ) {
      return next();
    }

    // Apply comprehensive security headers for all other requests
    helmetHandler(req, res, next);
  };
}

/**
 * Create CORS middleware configured for browser extension support.
 */
function createCorsMiddleware() {
  const originPolicy = createOriginPolicyFromEnv(process.env);

  const corsOptions = {
    credentials: true, // Allow cookies and authentication headers
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Requested-With',
      'X-CSRF-Token',
      'X-Socket-ID',
      'If-Match',
    ],
    exposedHeaders: ['Content-Length', 'X-Request-Id', 'X-List-Revision'],
  };

  return (req, res, next) => {
    const options = {
      ...corsOptions,
      origin(origin, callback) {
        let sameOrigin = false;
        try {
          sameOrigin =
            origin === new URL(`${req.protocol}://${req.get('host')}`).origin;
        } catch {
          /* Invalid authorities are not trusted. */
        }
        if (sameOrigin || isAllowedOrigin(origin, originPolicy))
          return callback(null, true);
        callback(new Error('Not allowed by CORS'));
      },
    };
    return cors(options)(req, res, next);
  };
}

module.exports = { createHelmetMiddleware, createCorsMiddleware };
