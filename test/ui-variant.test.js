const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
  UI_VARIANT_COOKIE,
  UI_VARIANT_COOKIE_MAX_AGE_MS,
  isUiVariant,
  normalizeUiVariant,
  readCookie,
  resolveUiVariant,
  uiVariantCookieOptions,
} = require('../utils/ui-variant');
const { createUiVariantMiddleware } = require('../middleware/ui-variant');

describe('ui-variant utils', () => {
  it('knows the classic and gothic variants only', () => {
    assert.strictEqual(isUiVariant('classic'), true);
    assert.strictEqual(isUiVariant('gothic'), true);
    assert.strictEqual(isUiVariant('Gothic'), false);
    assert.strictEqual(isUiVariant(undefined), false);
  });

  it('falls back to classic for anything unknown', () => {
    assert.strictEqual(normalizeUiVariant('gothic'), 'gothic');
    assert.strictEqual(normalizeUiVariant('neon'), 'classic');
    assert.strictEqual(normalizeUiVariant(null), 'classic');
  });

  it('reads one cookie out of a Cookie header', () => {
    const header = 'connect.sid=abc; sushe_ui=gothic; other=a%20b';
    assert.strictEqual(readCookie(header, 'sushe_ui'), 'gothic');
    assert.strictEqual(readCookie(header, 'other'), 'a b');
    assert.strictEqual(readCookie(header, 'missing'), null);
    assert.strictEqual(readCookie(undefined, 'sushe_ui'), null);
    assert.strictEqual(readCookie('bad=%E0%A4%A', 'bad'), '%E0%A4%A');
  });

  it("prefers the signed-in user's setting over the device cookie", () => {
    const cookieHeader = `${UI_VARIANT_COOKIE}=gothic`;
    assert.strictEqual(
      resolveUiVariant({ user: { uiVariant: 'classic' }, cookieHeader }),
      'classic'
    );
    assert.strictEqual(resolveUiVariant({ cookieHeader }), 'gothic');
    assert.strictEqual(resolveUiVariant({}), 'classic');
    assert.strictEqual(
      resolveUiVariant({ cookieHeader: `${UI_VARIANT_COOKIE}=bogus` }),
      'classic'
    );
  });

  it('builds a long-lived, http-only, same-site cookie', () => {
    assert.deepStrictEqual(uiVariantCookieOptions({ secure: true }), {
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      maxAge: UI_VARIANT_COOKIE_MAX_AGE_MS,
      path: '/',
    });
    assert.strictEqual(uiVariantCookieOptions().secure, false);
  });
});

function run(middleware, req) {
  const cookies = [];
  const res = {
    locals: {},
    cookie: (...args) => cookies.push(args),
  };
  let nextCalled = false;
  middleware({ headers: {}, ...req }, res, () => {
    nextCalled = true;
  });
  return { res, cookies, nextCalled };
}

describe('ui-variant middleware', () => {
  const middleware = createUiVariantMiddleware();

  it('renders signed-out pages with the device cookie and sets nothing', () => {
    const { res, cookies, nextCalled } = run(middleware, {
      headers: { cookie: 'sushe_ui=gothic' },
    });
    assert.strictEqual(res.locals.uiVariant, 'gothic');
    assert.strictEqual(cookies.length, 0);
    assert.strictEqual(nextCalled, true);
  });

  it("remembers a signed-in user's choice on the device", () => {
    const { res, cookies } = run(middleware, {
      user: { uiVariant: 'gothic' },
      secure: true,
    });
    assert.strictEqual(res.locals.uiVariant, 'gothic');
    assert.strictEqual(cookies.length, 1);
    assert.strictEqual(cookies[0][0], 'sushe_ui');
    assert.strictEqual(cookies[0][1], 'gothic');
    assert.strictEqual(cookies[0][2].secure, true);
  });

  it('moves the cookie back when the user returns to classic', () => {
    const { res, cookies } = run(middleware, {
      user: { uiVariant: 'classic' },
      headers: { cookie: 'sushe_ui=gothic' },
    });
    assert.strictEqual(res.locals.uiVariant, 'classic');
    assert.strictEqual(cookies[0][1], 'classic');
  });

  it('leaves a cookie that already matches alone', () => {
    const { cookies } = run(middleware, {
      user: { uiVariant: 'gothic' },
      headers: { cookie: 'sushe_ui=gothic' },
    });
    assert.strictEqual(cookies.length, 0);
  });

  it('never sets the device cookie for bearer-token requests', () => {
    // The session user is still on req here: ensureAuthAPI swaps it for
    // the token's user only later, at the route.
    const { res, cookies } = run(middleware, {
      user: { uiVariant: 'gothic' },
      headers: { authorization: 'Bearer abc' },
    });
    assert.strictEqual(res.locals.uiVariant, 'classic');
    assert.strictEqual(cookies.length, 0);
  });

  it('reads and writes a custom cookie name', () => {
    const custom = createUiVariantMiddleware({ cookieName: 'ui_test' });
    const signedOut = run(custom, {
      headers: { cookie: 'sushe_ui=classic; ui_test=gothic' },
    });
    assert.strictEqual(signedOut.res.locals.uiVariant, 'gothic');

    const signedIn = run(custom, { user: { uiVariant: 'gothic' } });
    assert.strictEqual(signedIn.cookies[0][0], 'ui_test');
  });
});
