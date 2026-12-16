const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  buildUserAgent,
  contactUrl,
  PROJECT_URL,
} = require('../utils/user-agent');

describe('user agent', () => {
  it('names the app and version with the deployment URL as contact', () => {
    assert.equal(
      buildUserAgent({
        baseUrl: 'https://music.example.org/app/',
        version: '9.9.9',
      }),
      'SuSheOnline/9.9.9 ( https://music.example.org )'
    );
  });

  it('falls back to the project URL when no public URL is configured', () => {
    for (const baseUrl of [
      undefined,
      '',
      'not a url',
      'ftp://example.org',
      'http://localhost:3000',
      'http://127.0.0.1:3000',
    ]) {
      assert.equal(contactUrl(baseUrl), PROJECT_URL);
    }
  });

  it('defaults to the package version', () => {
    const { version } = require('../package.json');
    assert.ok(buildUserAgent().startsWith(`SuSheOnline/${version} (`));
  });
});
