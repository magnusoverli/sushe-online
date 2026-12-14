const { describe, it } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const {
  contentHash,
  createHashedStyleMiddleware,
  createStyleAssetManifest,
  createStyleAssetResolver,
} = require('../utils/static-assets');

describe('static-assets', () => {
  it('creates content-hashed stylesheet paths', () => {
    const files = {
      [path.join('/public', 'styles', 'app.css')]: 'app css',
      [path.join('/public', 'styles', 'global.css')]: 'global css',
    };

    const manifest = createStyleAssetManifest({
      publicDir: '/public',
      fsModule: {
        readFileSync(filePath) {
          if (!(filePath in files)) throw new Error('missing');
          return files[filePath];
        },
      },
    });

    assert.match(
      manifest['/styles/app.css'],
      /^\/styles\/app-[a-f0-9]{12}\.css$/
    );
    assert.match(
      manifest['/styles/global.css'],
      /^\/styles\/global-[a-f0-9]{12}\.css$/
    );
  });

  it('serves hashed stylesheet paths from the canonical CSS file', () => {
    const middleware = createHashedStyleMiddleware({ publicDir: '/public' });
    let sentFile = null;
    let nextCalled = false;

    middleware(
      { path: '/styles/app-abcdef123456.css' },
      {
        sendFile(filePath) {
          sentFile = filePath;
        },
      },
      () => {
        nextCalled = true;
      }
    );

    assert.strictEqual(sentFile, path.join('/public', 'styles', 'app.css'));
    assert.strictEqual(nextCalled, false);
  });

  it('can recompute stylesheet hashes without caching', () => {
    let appCss = 'first app css';
    const files = {
      [path.join('/public', 'styles', 'global.css')]: 'global css',
    };
    const fsModule = {
      readFileSync(filePath) {
        if (filePath === path.join('/public', 'styles', 'app.css')) {
          return appCss;
        }
        if (!(filePath in files)) throw new Error('missing');
        return files[filePath];
      },
    };
    const resolver = createStyleAssetResolver({
      publicDir: '/public',
      fsModule,
      cache: false,
    });

    const firstPath = resolver('/styles/app.css');
    appCss = 'changed app css';
    const secondPath = resolver('/styles/app.css');

    assert.notStrictEqual(firstPath, secondPath);
    assert.match(secondPath, /^\/styles\/app-[a-f0-9]{12}\.css$/);
  });

  it('does not resolve non-stylesheet assets', () => {
    const resolver = createStyleAssetResolver({ publicDir: '/public' });

    assert.strictEqual(resolver('/images/logo.svg'), undefined);
  });

  it('hashes the vendor stylesheets, keeping them in their folders', () => {
    const files = {
      [path.join('/public', 'vendor', 'fonts', 'fonts.css')]: 'fonts css',
      [path.join('/public', 'vendor', 'fontawesome', 'css', 'all.min.css')]:
        'fa css',
    };

    const manifest = createStyleAssetManifest({
      publicDir: '/public',
      fsModule: {
        readFileSync(filePath) {
          if (!(filePath in files)) throw new Error('missing');
          return files[filePath];
        },
      },
    });

    assert.strictEqual(
      manifest['/vendor/fonts/fonts.css'],
      `/vendor/fonts/fonts-${contentHash('fonts css')}.css`
    );
    assert.strictEqual(
      manifest['/vendor/fontawesome/css/all.min.css'],
      `/vendor/fontawesome/css/all.min-${contentHash('fa css')}.css`
    );
  });

  it('serves hashed vendor stylesheet paths from the canonical file', () => {
    const middleware = createHashedStyleMiddleware({ publicDir: '/public' });
    let sentFile = null;

    middleware(
      { path: '/vendor/fontawesome/css/all.min-abcdef123456.css' },
      {
        sendFile(filePath) {
          sentFile = filePath;
        },
      },
      () => {}
    );

    assert.strictEqual(
      sentFile,
      path.join('/public', 'vendor', 'fontawesome', 'css', 'all.min.css')
    );
  });

  it('passes on paths that only resemble a hashed stylesheet', () => {
    const middleware = createHashedStyleMiddleware({ publicDir: '/public' });
    const paths = [
      '/vendor/fonts/other-abcdef123456.css',
      '/vendor/fonts/fonts-abcdef12345.css',
      '/vendor/fonts/fonts-ABCDEF123456.css',
      '/vendor/fonts/fontsXabcdef123456.css',
    ];

    for (const requestPath of paths) {
      let nextCalled = false;
      middleware(
        { path: requestPath },
        {
          sendFile() {
            assert.fail(`served ${requestPath}`);
          },
        },
        () => {
          nextCalled = true;
        }
      );
      assert.ok(nextCalled, requestPath);
    }
  });
});
