const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const HASH_LENGTH = 12;

// Built stylesheets (src/styles/<name>.css -> public/styles/<name>.css).
const STYLE_ENTRY_NAMES = [
  'global',
  'app',
  'auth',
  'aggregate',
  'extension-auth',
  'gothic',
  'gothic-auth',
];
// Vendor stylesheets copied by scripts/build-vendor-assets.js. Static files
// are cached immutably, so these need content-hashed URLs too: a deploy that
// changes them must not leave browsers on a stale copy.
const VENDOR_STYLE_PATHS = [
  '/vendor/fonts/fonts.css',
  '/vendor/fontawesome/css/all.min.css',
];
const STYLE_ASSET_PATHS = [
  ...STYLE_ENTRY_NAMES.map((name) => `/styles/${name}.css`),
  ...VENDOR_STYLE_PATHS,
];

/**
 * Short content hash used in fingerprinted asset URLs.
 * @param {string|Buffer} content
 * @returns {string}
 */
function contentHash(content) {
  return crypto
    .createHash('sha256')
    .update(content)
    .digest('hex')
    .slice(0, HASH_LENGTH);
}

/**
 * @param {string} assetPath - e.g. /vendor/fonts/fonts.css
 * @param {string} hash
 * @returns {string} e.g. /vendor/fonts/fonts-0123456789ab.css
 */
function hashedStylePath(assetPath, hash) {
  return assetPath.replace(/\.css$/, `-${hash}.css`);
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Hashed URL pattern -> canonical file, one per stylesheet.
const HASHED_STYLE_ROUTES = STYLE_ASSET_PATHS.map((assetPath) => ({
  assetPath,
  pattern: new RegExp(
    `^${escapeRegExp(assetPath.slice(0, -'.css'.length))}-[a-f0-9]{${HASH_LENGTH}}\\.css$`
  ),
}));

/**
 * Build a map of canonical style asset path -> content-hashed path.
 *
 * @param {Object} [options]
 * @param {string} [options.publicDir] - Root of the served public directory
 * @param {typeof fs} [options.fsModule] - Injectable fs module (tests)
 * @returns {Record<string, string>}
 */
function createStyleAssetManifest({ publicDir, fsModule = fs } = {}) {
  const root = publicDir || path.join(__dirname, '..', 'public');
  const manifest = {};

  STYLE_ASSET_PATHS.forEach((assetPath) => {
    const filePath = path.join(root, assetPath.slice(1));

    try {
      manifest[assetPath] = hashedStylePath(
        assetPath,
        contentHash(fsModule.readFileSync(filePath))
      );
    } catch (_error) {
      // Fall back to query-string versioning if the build artifact is absent.
    }
  });

  return manifest;
}

/**
 * Resolve a canonical style asset path to its content-hashed variant.
 *
 * @param {Object} [options]
 * @param {string} [options.publicDir] - Root of the served public directory
 * @param {typeof fs} [options.fsModule] - Injectable fs module (tests)
 * @param {boolean} [options.cache=true] - Reuse the manifest across calls
 * @returns {(assetPath: string) => string|undefined}
 */
function createStyleAssetResolver({
  publicDir,
  fsModule = fs,
  cache = true,
} = {}) {
  /** @type {Record<string, string>|null} */
  let manifest = null;

  return (assetPath) => {
    if (!STYLE_ASSET_PATHS.includes(assetPath)) return undefined;

    if (!cache || manifest === null) {
      manifest = createStyleAssetManifest({ publicDir, fsModule });
    }

    return manifest[assetPath];
  };
}

/**
 * Express middleware that serves hashed style URLs from the unhashed files.
 *
 * @param {Object} [options]
 * @param {string} [options.publicDir] - Root of the served public directory
 * @returns {import('express').RequestHandler}
 */
function createHashedStyleMiddleware({ publicDir } = {}) {
  const root = publicDir || path.join(__dirname, '..', 'public');

  return (req, res, next) => {
    const route = HASHED_STYLE_ROUTES.find(({ pattern }) =>
      pattern.test(req.path)
    );
    if (!route) {
      next();
      return;
    }

    res.sendFile(path.join(root, route.assetPath.slice(1)), (error) => {
      if (error) next();
    });
  };
}

// Files with fixed names that change in place (icons, the web manifest, the
// social image). Pages reference them through asset() with a version query,
// but iOS and crawlers also fetch the bare URLs, so they must not be cached
// for a year like hashed build output.
const MUTABLE_STATIC_PATTERN =
  /^\/(?:icons\/.*|favicon\.png|og-image\.png|manifest\.json)$/;
const MUTABLE_STATIC_CACHE_CONTROL = 'public, max-age=86400';

/**
 * Cache-Control override for a static file, or null to keep the immutable
 * default.
 * @param {string} urlPath - request path, e.g. /icons/ios/180.png
 * @returns {string|null}
 */
function staticCacheControl(urlPath) {
  return MUTABLE_STATIC_PATTERN.test(urlPath)
    ? MUTABLE_STATIC_CACHE_CONTROL
    : null;
}

module.exports = {
  contentHash,
  staticCacheControl,
  createHashedStyleMiddleware,
  createStyleAssetManifest,
  createStyleAssetResolver,
};
