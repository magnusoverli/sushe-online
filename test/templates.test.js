/**
 * Tests for templates.js utility functions
 * Tests formatDate, formatDateTime, and asset functions
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const {
  createSpotifyComponents,
} = require('../templates/spotify-components.js');

const PAGE_DATA_OPEN = '<script type="application/json" id="page-data">';
const pageData = (html) => {
  const start = html.indexOf(PAGE_DATA_OPEN) + PAGE_DATA_OPEN.length;
  return JSON.parse(html.slice(start, html.indexOf('</script>', start)));
};

const readStyle = (relPath) =>
  fs.readFileSync(path.join(__dirname, '../src/styles', relPath), 'utf8');

describe('templates utilities', () => {
  let templates;
  let originalAssetVersion;

  before(() => {
    // Save original env value
    originalAssetVersion = process.env.ASSET_VERSION;
    // Set a known value for testing
    process.env.ASSET_VERSION = 'test-version-123';
    // Clear module cache to reload with new env
    delete require.cache[require.resolve('../templates.js')];
    templates = require('../templates.js');
  });

  after(() => {
    // Restore original env value
    if (originalAssetVersion !== undefined) {
      process.env.ASSET_VERSION = originalAssetVersion;
    } else {
      delete process.env.ASSET_VERSION;
    }
  });

  describe('formatDate', () => {
    it('should return empty string for null date', () => {
      assert.strictEqual(templates.formatDate(null), '');
    });

    it('should return empty string for undefined date', () => {
      assert.strictEqual(templates.formatDate(undefined), '');
    });

    it('should return empty string for empty string date', () => {
      assert.strictEqual(templates.formatDate(''), '');
    });

    it('should return empty string for zero', () => {
      // 0 is falsy, should return empty string
      assert.strictEqual(templates.formatDate(0), '');
    });

    it('should format date in MM/DD/YYYY format by default (US locale)', () => {
      const date = new Date('2024-03-15T12:00:00Z');
      const result = templates.formatDate(date);
      // US locale: month/day/year
      assert.ok(result.includes('3') || result.includes('03'));
      assert.ok(result.includes('15'));
      assert.ok(result.includes('2024'));
    });

    it('should format date in MM/DD/YYYY format when explicitly specified', () => {
      const date = new Date('2024-12-25T12:00:00Z');
      const result = templates.formatDate(date, 'MM/DD/YYYY');
      // Should use en-US locale
      assert.ok(result.includes('12'));
      assert.ok(result.includes('25'));
      assert.ok(result.includes('2024'));
    });

    it('should format date in DD/MM/YYYY format (UK locale)', () => {
      const date = new Date('2024-03-15T12:00:00Z');
      const result = templates.formatDate(date, 'DD/MM/YYYY');
      // UK locale: day/month/year
      assert.ok(result.includes('15'));
      assert.ok(result.includes('2024'));
    });

    it('should handle date string input', () => {
      const result = templates.formatDate('2024-06-20');
      assert.ok(result.includes('2024'));
      assert.ok(result.includes('20') || result.includes('19')); // timezone may shift day
    });

    it('should handle timestamp number input', () => {
      const timestamp = new Date('2024-01-01T00:00:00Z').getTime();
      const result = templates.formatDate(timestamp);
      assert.ok(result.includes('2024'));
    });

    it('should handle ISO string input', () => {
      const result = templates.formatDate('2024-07-04T10:30:00.000Z');
      assert.ok(result.includes('2024'));
    });
  });

  describe('formatDateTime', () => {
    it('should return empty string for null date', () => {
      assert.strictEqual(templates.formatDateTime(null, true), '');
    });

    it('should return empty string for undefined date', () => {
      assert.strictEqual(templates.formatDateTime(undefined, false), '');
    });

    it('should return empty string for empty string date', () => {
      assert.strictEqual(templates.formatDateTime('', true), '');
    });

    it('should return empty string for zero', () => {
      assert.strictEqual(templates.formatDateTime(0, true), '');
    });

    it('should format datetime with 12-hour format when hour12 is true', () => {
      const date = new Date('2024-03-15T14:30:00Z');
      const result = templates.formatDateTime(date, true);
      // 12-hour format should have AM/PM
      assert.ok(
        result.toLowerCase().includes('am') ||
          result.toLowerCase().includes('pm'),
        `Expected AM/PM in result: ${result}`
      );
    });

    it('should format datetime with 24-hour format when hour12 is false', () => {
      const date = new Date('2024-03-15T14:30:00Z');
      const result = templates.formatDateTime(date, false);
      // Should contain the time portion
      assert.ok(result.includes(':'), `Expected colon in time: ${result}`);
    });

    it('should use US locale by default (MM/DD/YYYY format)', () => {
      const date = new Date('2024-03-15T14:30:00Z');
      const result = templates.formatDateTime(date, true, 'MM/DD/YYYY');
      // US format: month comes before day
      assert.ok(result.includes('2024'));
    });

    it('should use UK locale for DD/MM/YYYY format', () => {
      const date = new Date('2024-03-15T14:30:00Z');
      const result = templates.formatDateTime(date, true, 'DD/MM/YYYY');
      // UK format
      assert.ok(result.includes('2024'));
    });

    it('should include hours and minutes', () => {
      const date = new Date('2024-03-15T09:45:00Z');
      const result = templates.formatDateTime(date, false);
      // Should have time component with colon
      assert.ok(result.includes(':'), `Expected time separator: ${result}`);
    });

    it('should handle date string input', () => {
      const result = templates.formatDateTime('2024-06-20T15:00:00Z', true);
      assert.ok(result.includes('2024'));
      assert.ok(result.includes(':'));
    });

    it('should handle timestamp number input', () => {
      const timestamp = new Date('2024-01-01T12:00:00Z').getTime();
      const result = templates.formatDateTime(timestamp, false);
      assert.ok(result.includes('2024'));
    });

    it('should default to MM/DD/YYYY format when format not specified', () => {
      const date = new Date('2024-03-15T14:30:00Z');
      // Third param defaults to 'MM/DD/YYYY'
      const result = templates.formatDateTime(date, true);
      assert.ok(result.includes('2024'));
    });
  });

  describe('asset', () => {
    it('should append version query parameter to path', () => {
      const result = templates.asset('/styles/main.css');
      assert.strictEqual(result, '/styles/main.css?v=test-version-123');
    });

    it('should work with js files', () => {
      const result = templates.asset('/js/some-file.js');
      assert.strictEqual(result, '/js/some-file.js?v=test-version-123');
    });

    it('should work with paths without leading slash', () => {
      const result = templates.asset('images/logo.png');
      assert.strictEqual(result, 'images/logo.png?v=test-version-123');
    });

    it('should handle empty path', () => {
      const result = templates.asset('');
      assert.strictEqual(result, '?v=test-version-123');
    });

    it('should handle paths with existing query params', () => {
      // Note: this appends another query param (may not be ideal but testing current behavior)
      const result = templates.asset('/file.js?existing=param');
      assert.strictEqual(result, '/file.js?existing=param?v=test-version-123');
    });

    it('should handle deep nested paths', () => {
      const result = templates.asset('/assets/icons/ui/arrow.svg');
      assert.strictEqual(
        result,
        '/assets/icons/ui/arrow.svg?v=test-version-123'
      );
    });

    it('should handle paths with dots', () => {
      const result = templates.asset('/styles/app.min.css');
      assert.strictEqual(result, '/styles/app.min.css?v=test-version-123');
    });
  });

  describe('vite manifest helpers', () => {
    it('returns the entry asset and static import preload hrefs', () => {
      const { viteAsset, viteModulePreloads } =
        templates.createViteManifestHelpers({
          manifest: {
            'src/js/main.js': {
              file: 'assets/main.js',
              imports: ['_runtime.js', '_shared.js'],
              dynamicImports: ['src/js/modules/settings-drawer.js'],
            },
            '_runtime.js': {
              file: 'chunks/runtime.js',
            },
            '_shared.js': {
              file: 'chunks/shared.js',
              imports: ['_runtime.js', '_nested.js'],
              dynamicImports: ['src/js/modules/later.js'],
            },
            '_nested.js': {
              file: 'chunks/nested.js',
            },
            'src/js/modules/settings-drawer.js': {
              file: 'chunks/settings-drawer.js',
            },
          },
        });

      assert.strictEqual(viteAsset('src/js/main.js'), '/js/assets/main.js');
      assert.deepStrictEqual(viteModulePreloads('src/js/main.js'), [
        '/js/chunks/runtime.js',
        '/js/chunks/shared.js',
        '/js/chunks/nested.js',
      ]);
    });

    it('falls back when the manifest cannot be read', () => {
      const { viteAsset, viteModulePreloads } =
        templates.createViteManifestHelpers({
          fsModule: {
            readFileSync() {
              throw new Error('missing manifest');
            },
          },
        });

      assert.strictEqual(viteAsset('src/js/main.js'), '/js/main.js');
      assert.deepStrictEqual(viteModulePreloads('src/js/main.js'), []);
      assert.strictEqual(viteAsset('src/js/auth.js'), '/js/auth.js');
    });

    it('re-reads the manifest after rebuilds unless caching', () => {
      let build = 'a';
      const fsModule = {
        readFileSync: () =>
          JSON.stringify({
            'src/js/main.js': { file: `assets/main-${build}.js` },
          }),
      };
      const dev = templates.createViteManifestHelpers({
        fsModule,
        cache: false,
      });
      const prod = templates.createViteManifestHelpers({
        fsModule,
        cache: true,
      });

      assert.strictEqual(dev.viteAsset(), '/js/assets/main-a.js');
      assert.strictEqual(prod.viteAsset(), '/js/assets/main-a.js');
      build = 'b';
      assert.strictEqual(dev.viteAsset(), '/js/assets/main-b.js');
      assert.strictEqual(prod.viteAsset(), '/js/assets/main-a.js');
    });
  });

  describe('spotify components', () => {
    it('should limit recommendation reasoning to Telegram caption length', () => {
      const { modalPortalComponent } = createSpotifyComponents({
        modalShell: ({ id, title, body, footer }) =>
          `<div id="${id}"><h3>${title}</h3>${body}${footer}</div>`,
        menuItem: () => '',
      });

      const html = modalPortalComponent();

      assert.match(html, /id="reasoningText"[^>]*maxlength="300"/);
      assert.match(html, /id="reasoningCharCount">0<\/span> \/ 300/);
    });
  });

  describe('asset with default version', () => {
    it('should use Date.now() when ASSET_VERSION not set', async () => {
      // Clear the module cache
      delete require.cache[require.resolve('../templates.js')];

      // Remove ASSET_VERSION
      const savedVersion = process.env.ASSET_VERSION;
      delete process.env.ASSET_VERSION;

      // Reload module
      const freshTemplates = require('../templates.js');

      const result = freshTemplates.asset('/test.js');

      // Should have a numeric timestamp version
      const match = result.match(/\?v=(\d+)$/);
      assert.ok(match, `Expected numeric version, got: ${result}`);

      const version = parseInt(match[1], 10);
      const now = Date.now();
      // Version should be a recent timestamp (within last minute)
      assert.ok(version > now - 60000, 'Version should be recent timestamp');
      assert.ok(version <= now, 'Version should not be in the future');

      // Restore
      process.env.ASSET_VERSION = savedVersion;
      delete require.cache[require.resolve('../templates.js')];
    });
  });

  describe('htmlTemplate', () => {
    it('should wrap content in layout', () => {
      const content = '<div>Test Content</div>';
      const result = templates.htmlTemplate(content);

      assert.ok(typeof result === 'string');
      assert.ok(result.includes('Test Content'));
      assert.ok(result.includes('<!DOCTYPE html>'));
      assert.ok(result.includes('<html'));
      assert.ok(result.includes('</html>'));
    });

    it('should use custom title', () => {
      const result = templates.htmlTemplate(
        '<div>Content</div>',
        'Custom Title'
      );

      assert.ok(result.includes('Custom Title'));
    });

    it('should use default title when not provided', () => {
      const result = templates.htmlTemplate('<div>Content</div>');

      assert.ok(result.includes('SuShe Auth'));
    });

    it('should pass user data to layout', () => {
      const user = { username: 'testuser', email: 'test@example.com' };
      const result = templates.htmlTemplate(
        '<div>Content</div>',
        'Title',
        user
      );

      // The template should have user context available
      assert.ok(typeof result === 'string');
      assert.ok(result.length > 0);
    });

    it('should render Gothic Precision unless asked for the classic layout', () => {
      for (const variant of [undefined, 'gothic', 'bogus']) {
        const result = templates.htmlTemplate(
          '<p>Body</p>',
          'T',
          null,
          variant
        );
        assert.ok(result.includes('data-ui="gothic"'), String(variant));
      }
      const classic = templates.htmlTemplate(
        '<p>Body</p>',
        'T',
        null,
        'classic'
      );
      assert.ok(!classic.includes('data-ui="gothic"'));
      assert.ok(!classic.includes('/styles/gothic'));
    });

    it('should render the Gothic Precision layout around the same body', () => {
      const result = templates.htmlTemplate('<p>Body</p>', 'T', null, 'gothic');
      assert.ok(result.includes('<html lang="en" data-ui="gothic">'));
      assert.ok(result.includes('/styles/gothic'));
      assert.ok(result.includes('/styles/auth'));
      assert.ok(result.includes('S·U·S·H·E'));
      assert.ok(result.includes('class="g-rule g-auth-rule"'));
      assert.ok(result.includes('<p>Body</p>'));
    });

    it('should include asset helper functions', () => {
      const result = templates.htmlTemplate('<div>Content</div>');

      // Should have cache-busted assets.
      assert.ok(
        result.includes('/styles/global-') ||
          result.includes('/styles/global.css?v=')
      );
    });

    it('should load self-hosted fonts with a link instead of invalid CSS import', () => {
      const result = templates.htmlTemplate('<div>Content</div>');

      assert.match(result, /\/vendor\/fonts\/fonts-[a-f0-9]{12}\.css/);
      assert.ok(!result.includes('fonts.googleapis.com'));
      assert.ok(!result.includes('@import url('));
    });

    it('should allow classic auth pages to scroll on short mobile screens', () => {
      const result = templates.htmlTemplate(
        '<div>Content</div>',
        'T',
        null,
        'classic'
      );

      assert.ok(result.includes('overflow-y-auto'));
      assert.ok(!result.includes('relative overflow-hidden'));
    });

    it('should use an opaque iOS PWA status bar', () => {
      const result = templates.htmlTemplate('<div>Content</div>');

      assert.ok(!result.includes('apple-mobile-web-app-status-bar-style'));
      assert.ok(result.includes('<meta name="theme-color" content="#0c0d0f">'));
    });
  });

  describe('registerTemplate', () => {
    let mockReq;
    let mockFlash;

    before(() => {
      mockReq = {
        csrfToken: () => 'test-csrf-token-123',
      };
      mockFlash = { error: [], info: [] };
    });

    it('should render registration form', () => {
      const result = templates.registerTemplate(mockReq, mockFlash);

      assert.ok(typeof result === 'string');
      assert.ok(result.includes('Join SuShe Online'));
      assert.ok(result.includes('form'));
      assert.ok(result.includes('method="post"'));
      assert.ok(result.includes('action="/register"'));
    });

    it('returns only the page body for the layout to wrap', () => {
      const result = templates.registerTemplate(mockReq, mockFlash);
      assert.ok(!result.includes('<html'));
      assert.ok(!result.includes('<body'));
    });

    it('should include CSRF token', () => {
      const result = templates.registerTemplate(mockReq, mockFlash);

      assert.ok(result.includes('_csrf'));
      assert.ok(result.includes('test-csrf-token-123'));
    });

    it('should include email field', () => {
      const result = templates.registerTemplate(mockReq, mockFlash);

      assert.ok(result.includes('name="email"'));
      assert.ok(result.includes('type="email"'));
      assert.ok(result.includes('Email Address'));
    });

    it('should include username field', () => {
      const result = templates.registerTemplate(mockReq, mockFlash);

      assert.ok(result.includes('name="username"'));
      assert.ok(result.includes('type="text"'));
      assert.ok(result.includes('Username'));
    });

    it('should include password field', () => {
      const result = templates.registerTemplate(mockReq, mockFlash);

      assert.ok(result.includes('name="password"'));
      assert.ok(result.includes('type="password"'));
      assert.ok(result.includes('Password'));
    });

    it('should include confirm password field', () => {
      const result = templates.registerTemplate(mockReq, mockFlash);

      assert.ok(result.includes('name="confirmPassword"'));
      assert.ok(result.includes('Confirm Password'));
    });

    it('should include submit button', () => {
      const result = templates.registerTemplate(mockReq, mockFlash);

      assert.ok(result.includes('type="submit"'));
      assert.ok(result.includes('Create account'));
    });

    it('should display error flash message', () => {
      const flashWithError = { error: ['Registration failed'], info: [] };
      const result = templates.registerTemplate(mockReq, flashWithError);

      assert.ok(result.includes('Registration failed'));
      assert.ok(result.includes('text-danger'));
    });

    it('should not display error when flash is empty', () => {
      const result = templates.registerTemplate(mockReq, mockFlash);

      // Should not have error message paragraph when no error
      assert.ok(!result.includes('flash-message'));
    });

    it('should include link to login', () => {
      const result = templates.registerTemplate(mockReq, mockFlash);

      assert.ok(result.includes('href="/login"'));
      assert.ok(result.includes('Return to login'));
    });
  });

  describe('loginTemplate', () => {
    let mockReq;
    let mockFlash;

    before(() => {
      mockReq = {
        csrfToken: () => 'test-csrf-token-456',
        session: {
          attemptedEmail: null,
        },
      };
      mockFlash = { error: [], info: [] };
    });

    it('should render login form', () => {
      const result = templates.loginTemplate(mockReq, mockFlash);

      assert.ok(typeof result === 'string');
      assert.ok(result.includes('form'));
      assert.ok(result.includes('action="/login"'));
    });

    it('should include CSRF token', () => {
      const result = templates.loginTemplate(mockReq, mockFlash);

      assert.ok(result.includes('test-csrf-token-456'));
    });

    it('should include email field', () => {
      const result = templates.loginTemplate(mockReq, mockFlash);

      assert.ok(result.includes('name="email"'));
      assert.ok(result.includes('type="email"'));
    });

    it('should include password field', () => {
      const result = templates.loginTemplate(mockReq, mockFlash);

      assert.ok(result.includes('name="password"'));
      assert.ok(result.includes('type="password"'));
    });

    it('should pre-fill attemptedEmail from session', () => {
      const reqWithEmail = {
        csrfToken: () => 'csrf',
        session: { attemptedEmail: 'test@example.com' },
      };
      const result = templates.loginTemplate(reqWithEmail, mockFlash);

      assert.ok(result.includes('test@example.com'));
    });

    it('should handle missing attemptedEmail in session', () => {
      const result = templates.loginTemplate(mockReq, mockFlash);

      assert.ok(typeof result === 'string');
      assert.ok(result.includes('Email'));
    });
  });

  describe('forgotPasswordTemplate', () => {
    let mockReq;
    let mockFlash;

    before(() => {
      mockReq = {
        csrfToken: () => 'test-csrf-token-789',
      };
      mockFlash = { error: [], info: [] };
    });

    it('should render forgot password form', () => {
      const result = templates.forgotPasswordTemplate(mockReq, mockFlash);

      assert.ok(typeof result === 'string');
      assert.ok(result.includes('Forgot password'));
      assert.ok(result.includes('form'));
      assert.ok(result.includes('action="/forgot"'));
    });

    it('should include CSRF token', () => {
      const result = templates.forgotPasswordTemplate(mockReq, mockFlash);

      assert.ok(result.includes('_csrf'));
      assert.ok(result.includes('test-csrf-token-789'));
    });

    it('should include email field', () => {
      const result = templates.forgotPasswordTemplate(mockReq, mockFlash);

      assert.ok(result.includes('name="email"'));
      assert.ok(result.includes('type="email"'));
      assert.ok(result.includes('Email Address'));
    });

    it('should include submit button', () => {
      const result = templates.forgotPasswordTemplate(mockReq, mockFlash);

      assert.ok(result.includes('type="submit"'));
      assert.ok(result.includes('Reset password'));
    });

    it('should display info flash message', () => {
      const flashWithInfo = {
        error: [],
        info: ['Password reset email sent'],
      };
      const result = templates.forgotPasswordTemplate(mockReq, flashWithInfo);

      assert.ok(result.includes('Password reset email sent'));
      assert.ok(result.includes('text-blue-400'));
    });

    it('should display error flash message', () => {
      const flashWithError = { error: ['Email not found'], info: [] };
      const result = templates.forgotPasswordTemplate(mockReq, flashWithError);

      assert.ok(result.includes('Email not found'));
      assert.ok(result.includes('text-danger'));
    });

    it('should include link back to login', () => {
      const result = templates.forgotPasswordTemplate(mockReq, mockFlash);

      assert.ok(result.includes('href="/login"'));
      assert.ok(result.includes('Return to login'));
    });
  });

  describe('resetPasswordTemplate', () => {
    it('should render reset password form with token', () => {
      const token = 'reset-token-abc123';
      const result = templates.resetPasswordTemplate(token, 'csrf-token');

      assert.ok(typeof result === 'string');
      assert.ok(result.includes('Reset your password'));
      assert.ok(result.includes('form'));
      assert.ok(result.includes(`action="/reset/${token}"`));
    });

    it('should include CSRF token', () => {
      const result = templates.resetPasswordTemplate('token', 'csrf-123');

      assert.ok(result.includes('_csrf'));
      assert.ok(result.includes('csrf-123'));
    });

    it('should include password field', () => {
      const result = templates.resetPasswordTemplate('token', 'csrf');

      assert.ok(result.includes('name="password"'));
      assert.ok(result.includes('type="password"'));
      assert.ok(result.includes('New Password'));
    });

    it('should include submit button', () => {
      const result = templates.resetPasswordTemplate('token', 'csrf');

      assert.ok(result.includes('type="submit"'));
      assert.ok(result.includes('Reset password'));
    });

    it('should work without CSRF token', () => {
      const result = templates.resetPasswordTemplate('token');

      assert.ok(typeof result === 'string');
      assert.ok(result.includes('Reset your password'));
    });
  });

  describe('invalidTokenTemplate', () => {
    it('should render invalid token message', () => {
      const result = templates.invalidTokenTemplate();

      assert.ok(typeof result === 'string');
      assert.ok(result.includes('expired or is invalid'));
      assert.ok(result.includes('text-danger'));
    });

    it('should include link to request new reset link', () => {
      const result = templates.invalidTokenTemplate();

      assert.ok(result.includes('href="/forgot"'));
      assert.ok(result.includes('Request a new reset link'));
    });
  });

  describe('spotifyTemplate', () => {
    it('should render full Spotify app page', () => {
      const user = {
        username: 'testuser',
        email: 'test@example.com',
        accentColor: '#dc2626',
      };
      const result = templates.spotifyTemplate(user);

      assert.ok(typeof result === 'string');
      assert.ok(result.includes('<!DOCTYPE html>'));
      assert.ok(result.includes('SuShe Online'));
    });

    it('should opt the app page into Gothic Precision for users on it', () => {
      const classic = templates.spotifyTemplate({ username: 'a' });
      assert.ok(!classic.includes('data-ui="gothic"'));
      assert.ok(!classic.includes('/styles/gothic'));

      const gothic = templates.spotifyTemplate({
        username: 'a',
        uiVariant: 'gothic',
      });
      assert.ok(gothic.includes('<html lang="en" data-ui="gothic">'));
      assert.ok(gothic.includes('/styles/gothic'));
    });

    it('should include user data in the page data block', () => {
      const user = {
        username: 'testuser',
        email: 'test@example.com',
      };
      const result = templates.spotifyTemplate(user, 'csrf-abc');

      const data = pageData(result);
      assert.strictEqual(data.currentUser.username, 'testuser');
      assert.strictEqual(data.csrfToken, 'csrf-abc');
      assert.ok(!result.includes('window.currentUser'));
    });

    it('should use user accent color', () => {
      const user = {
        username: 'test',
        accentColor: '#ff0000',
      };
      const result = templates.spotifyTemplate(user);

      assert.ok(result.includes('#ff0000'));
      assert.ok(result.includes('--accent-color'));
    });

    it('should use default accent color when not provided', () => {
      const user = { username: 'test' };
      const result = templates.spotifyTemplate(user);

      assert.ok(result.includes('--accent-color: #c0d0e0;')); // Glacial silver
    });

    it('should include sidebar', () => {
      const user = { username: 'test' };
      const result = templates.spotifyTemplate(user);

      assert.ok(result.includes('sidebar'));
      assert.ok(result.includes('Lists'));
    });

    it('uses one width token for the desktop sidebar grid', () => {
      const result = templates.spotifyTemplate({ username: 'test' });
      const layoutCss = readStyle('app/layout.css');

      assert.ok(layoutCss.includes('--sidebar-width: 15rem'));
      assert.ok(
        layoutCss.includes('grid-template-columns: var(--sidebar-width) 1fr')
      );
      assert.ok(result.includes('lg:w-60'));
      assert.ok(!result.includes('14.5rem'));
    });

    it('announces toasts through a status live region', () => {
      const result = templates.spotifyTemplate({ username: 'test' });
      assert.ok(
        result.includes('<div id="toast" class="toast" role="status">')
      );
    });

    it('should include create list button', () => {
      const user = { username: 'test' };
      const result = templates.spotifyTemplate(user);

      assert.ok(result.includes('createListBtn'));
      assert.ok(result.includes('Create List'));
    });

    it('should include import button', () => {
      const user = { username: 'test' };
      const result = templates.spotifyTemplate(user);

      assert.ok(result.includes('importBtn'));
      assert.ok(result.includes('Import List'));
    });

    it('should include add album FAB', () => {
      const user = { username: 'test' };
      const result = templates.spotifyTemplate(user);

      assert.ok(result.includes('addAlbumFAB'));
      assert.ok(result.includes('fa-plus'));
    });

    it('should include mobile menu', () => {
      const user = { username: 'test' };
      const result = templates.spotifyTemplate(user);

      assert.ok(result.includes('mobileMenu'));
      assert.ok(result.includes('mobileMenuDrawer'));
    });

    it('should include all modals', () => {
      const user = { username: 'test' };
      const result = templates.spotifyTemplate(user);

      assert.ok(result.includes('createListModal'));
      assert.ok(result.includes('renameListModal'));
      assert.ok(result.includes('addAlbumModal'));
      assert.ok(result.includes('confirmationModal'));
    });

    it('should not paint the settings drawer before it is opened', () => {
      const result = templates.spotifyTemplate({ username: 'test' });

      assert.ok(
        result.includes(
          'id="settingsDrawer" class="settings-drawer" hidden aria-hidden="true"'
        )
      );
    });

    it('should include lastSelectedList in window object', () => {
      const user = {
        username: 'test',
        lastSelectedList: 'My Favorite Albums',
      };
      const result = templates.spotifyTemplate(user);

      assert.strictEqual(
        pageData(result).lastSelectedList,
        'My Favorite Albums'
      );
    });

    it('should handle null lastSelectedList', () => {
      const user = { username: 'test', lastSelectedList: null };
      const result = templates.spotifyTemplate(user);

      assert.strictEqual(pageData(result).lastSelectedList, null);
    });

    it('should include the app module script without an asset version query', () => {
      const user = { username: 'test' };
      const result = templates.spotifyTemplate(user);

      assert.match(result, /src="\/js\/(assets\/main-[^"]+\.js|main\.js)"/);
      assert.ok(!result.includes('src="/js/main.js?v='));
      assert.ok(result.includes('type="module"'));
    });

    it('should include CSS files', () => {
      const user = { username: 'test' };
      const result = templates.spotifyTemplate(user);

      assert.ok(
        result.includes('/styles/global-') ||
          result.includes('/styles/global.css?v=')
      );
      assert.ok(
        result.includes('/styles/app-') || result.includes('/styles/app.css?v=')
      );
    });

    it('should allow mobile pinch zoom', () => {
      const user = { username: 'test' };
      const result = templates.spotifyTemplate(user);

      assert.ok(
        result.includes(
          'content="width=device-width, initial-scale=1.0, viewport-fit=cover"'
        )
      );
      assert.ok(!result.includes('maximum-scale'));
      assert.ok(!result.includes('user-scalable'));
    });

    it('should use an opaque iOS PWA status bar', () => {
      const user = { username: 'test' };
      const result = templates.spotifyTemplate(user);

      assert.ok(!result.includes('apple-mobile-web-app-status-bar-style'));
    });

    it('renders an empty decorative status bar strip outside the app grid', () => {
      assert.match(
        templates.spotifyTemplate({ username: 'test' }),
        /<div class="ios-status-bar-edge" aria-hidden="true"><\/div>\s*<div class="app-layout">/
      );
    });

    it('should render valid album context menu markup', () => {
      const user = { username: 'test' };
      const result = templates.spotifyTemplate(user);

      assert.ok(result.includes('id="removeAlbumOption"'));
      assert.ok(result.includes('id="disqualifyAlbumOption"'));
      assert.ok(result.includes('id="disqualificationReasonModal"'));
      assert.doesNotMatch(
        result,
        /id="removeAlbumOption"[\s\S]*?<\/button>\s*<\/button>/
      );
    });

    it('keeps behaviour out of inline scripts and handlers', () => {
      const result = templates.spotifyTemplate({ username: 'test' });
      // Only the pre-paint sidebar state script stays inline.
      assert.strictEqual(result.match(/<script>/g).length, 1);
      assert.ok(result.includes("localStorage.getItem('sidebarCollapsed')"));
      assert.ok(!result.includes('onclick='));
    });
  });

  describe('aggregateListTemplate', () => {
    it('should account for mobile safe areas and reduced motion in reveal UI', () => {
      const result = templates.aggregateListTemplate(
        { username: 'test' },
        2024
      );
      const pageCss = readStyle('aggregate/page.css');

      assert.ok(result.includes('/styles/aggregate'));
      assert.ok(
        pageCss.includes(
          'bottom: calc(2rem + env(safe-area-inset-bottom, 0px))'
        )
      );
      assert.ok(pageCss.includes('@media (prefers-reduced-motion: reduce)'));
      assert.ok(pageCss.includes('.burn-overlay.burning'));
      assert.ok(pageCss.includes('.golden-rays'));
    });
  });

  describe('headerComponent', () => {
    it('should render header with user info', () => {
      const user = { username: 'testuser', email: 'test@example.com' };
      const result = templates.headerComponent(user);

      assert.ok(typeof result === 'string');
      assert.ok(result.includes('<header'));
    });

    it('should avoid fixed and sticky compositor layers in the mobile header', () => {
      const result = templates.headerComponent({ username: 'test' });

      assert.ok(result.includes('<header class="relative '));
      assert.ok(result.includes('class="absolute bottom-full'));
      assert.ok(!result.includes('class="fixed top-0'));
    });

    it('should include SuShe logo link', () => {
      const user = { username: 'test' };
      const result = templates.headerComponent(user);

      assert.ok(result.includes('SuShe'));
      assert.ok(result.includes('href="/"'));
    });

    it('should include settings button', () => {
      const user = { username: 'test' };
      const result = templates.headerComponent(user);

      // Settings is now a button that opens a drawer, not a direct link
      assert.ok(result.includes('data-app-action="open-settings"'));
      assert.ok(!result.includes('onclick='));
      assert.ok(result.includes('fa-sliders-h'));
    });

    it('should not include logout link in header', () => {
      const user = { username: 'test' };
      const result = templates.headerComponent(user);

      assert.ok(!result.includes('href="/logout"'));
      assert.ok(!result.includes('fa-sign-out-alt'));
    });

    it('should render mobile menu button for home section', () => {
      const user = { username: 'test' };
      const result = templates.headerComponent(user, 'home');

      assert.ok(result.includes('data-app-action="toggle-mobile-menu"'));
      assert.ok(result.includes('fa-bars'));
      assert.ok(result.includes('id="mobileAlbumSearchBtn"'));
      assert.ok(result.includes('aria-controls="mobileAlbumSearchBar"'));
      assert.ok(!result.includes('openMobileAlbumSearch'));
    });

    it('should default to home section', () => {
      const user = { username: 'test' };
      const result = templates.headerComponent(user);

      // Default is 'home', so should have mobile menu toggle
      assert.ok(result.includes('data-app-action="toggle-mobile-menu"'));
    });
  });

  describe('extensionAuthTemplate', () => {
    it('renders the Gothic page with the logo, rule and the user accent', () => {
      const html = templates.extensionAuthTemplate('csrf-1', {
        accentColor: '#3366cc',
      });
      assert.ok(html.includes('<html lang="en" data-ui="gothic">'));
      assert.ok(html.includes('class="g-logo g-auth-logo"'));
      assert.ok(html.includes('class="g-rule g-auth-rule"'));
      assert.ok(html.includes('#3366cc'));
      assert.ok(html.includes('id="authorizeBtn"'));
      assert.deepStrictEqual(pageData(html), { csrfToken: 'csrf-1' });
    });

    it('falls back to the default accent without a user', () => {
      const html = templates.extensionAuthTemplate();
      assert.ok(html.includes('data-ui="gothic"'));
      assert.deepStrictEqual(pageData(html), { csrfToken: '' });
    });
  });
});
