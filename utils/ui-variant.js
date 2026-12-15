/**
 * Interface variant: the classic interface or the opt-in Gothic Precision
 * interface. Each user picks one in Settings (users.ui_variant). Pages a
 * signed-out visitor sees (login, register, password reset) follow the
 * variant last used on that device, remembered in a cookie.
 *
 * Pure helpers: no I/O, no Express.
 *
 * @module utils/ui-variant
 */

const UI_VARIANTS = Object.freeze({
  CLASSIC: 'classic',
  GOTHIC: 'gothic',
});

/** @type {readonly string[]} */
const ALLOWED_UI_VARIANTS = Object.freeze(Object.values(UI_VARIANTS));

const DEFAULT_UI_VARIANT = UI_VARIANTS.CLASSIC;

/** Cookie that remembers the device's last interface for signed-out pages. */
const UI_VARIANT_COOKIE = 'sushe_ui';

const UI_VARIANT_COOKIE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * @param {unknown} value
 * @returns {boolean} Whether value names a known variant.
 */
function isUiVariant(value) {
  return typeof value === 'string' && ALLOWED_UI_VARIANTS.includes(value);
}

/**
 * @param {unknown} value
 * @returns {string} value when it names a known variant, else the default.
 */
function normalizeUiVariant(value) {
  return typeof value === 'string' && isUiVariant(value)
    ? value
    : DEFAULT_UI_VARIANT;
}

/**
 * Read one cookie from a raw Cookie header.
 *
 * @param {string|undefined} header - req.headers.cookie
 * @param {string} name
 * @returns {string|null}
 */
function readCookie(header, name) {
  if (typeof header !== 'string' || !header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const raw = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

/**
 * The variant a request should be rendered with: the signed-in user's
 * setting, otherwise the device cookie, otherwise the default.
 *
 * @param {{ user?: { uiVariant?: string } | null, cookieHeader?: string, cookieName?: string }} input
 * @returns {string}
 */
function resolveUiVariant({
  user = null,
  cookieHeader,
  cookieName = UI_VARIANT_COOKIE,
} = {}) {
  if (user) return normalizeUiVariant(user.uiVariant);
  return normalizeUiVariant(readCookie(cookieHeader, cookieName));
}

/**
 * Cookie options for the device cookie.
 *
 * @param {{ secure?: boolean }} [options]
 */
function uiVariantCookieOptions({ secure = false } = {}) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: !!secure,
    maxAge: UI_VARIANT_COOKIE_MAX_AGE_MS,
    path: '/',
  };
}

module.exports = {
  UI_VARIANTS,
  ALLOWED_UI_VARIANTS,
  DEFAULT_UI_VARIANT,
  UI_VARIANT_COOKIE,
  UI_VARIANT_COOKIE_MAX_AGE_MS,
  isUiVariant,
  normalizeUiVariant,
  readCookie,
  resolveUiVariant,
  uiVariantCookieOptions,
};
