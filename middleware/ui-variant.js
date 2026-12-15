/**
 * Interface variant middleware.
 *
 * Puts the variant the page should render with on res.locals.uiVariant, and
 * keeps the device cookie in step with the signed-in user's setting so the
 * login page shows the same interface after sign-out.
 *
 * Register after passport.session() so req.user is known.
 *
 * @module middleware/ui-variant
 */

const {
  UI_VARIANT_COOKIE,
  readCookie,
  resolveUiVariant,
  uiVariantCookieOptions,
} = require('../utils/ui-variant');

/**
 * @param {Object} [deps]
 * @param {string} [deps.cookieName]
 * @returns {import('express').RequestHandler}
 */
function createUiVariantMiddleware(deps = {}) {
  const { cookieName = UI_VARIANT_COOKIE } = deps;

  return function uiVariantMiddleware(req, res, next) {
    const cookieHeader = req.headers?.cookie;
    // A request with an Authorization header is authenticated by token
    // later (ensureAuthAPI ignores the session then), so its session user
    // must not decide the variant or touch the device cookie.
    const tokenRequest = req.headers?.authorization != null;
    const user = tokenRequest ? null : req.user || null;
    const variant = resolveUiVariant({ user, cookieHeader, cookieName });
    res.locals.uiVariant = variant;

    if (user && readCookie(cookieHeader, cookieName) !== variant) {
      res.cookie(
        cookieName,
        variant,
        uiVariantCookieOptions({ secure: !!req.secure })
      );
    }
    next();
  };
}

module.exports = { createUiVariantMiddleware };
