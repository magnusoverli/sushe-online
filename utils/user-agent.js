/**
 * One identifying User-Agent for every outbound API request.
 *
 * MusicBrainz, Wikimedia and others ask clients to name the application and
 * give a way to reach whoever runs it; anonymous or placeholder agents get
 * throttled or blocked first.
 */

const { version: PACKAGE_VERSION } = require('../package.json');

const PROJECT_URL = 'https://github.com/magnusoverli/sushe-online';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']);

/**
 * The public URL of this deployment, or the project URL when none is set or
 * the configured one is only reachable locally.
 * @param {string|undefined} baseUrl
 * @returns {string}
 */
function contactUrl(baseUrl) {
  if (typeof baseUrl !== 'string' || !baseUrl.trim()) return PROJECT_URL;
  try {
    const url = new URL(baseUrl.trim());
    if (!['http:', 'https:'].includes(url.protocol)) return PROJECT_URL;
    if (LOCAL_HOSTS.has(url.hostname)) return PROJECT_URL;
    return url.origin;
  } catch {
    return PROJECT_URL;
  }
}

/**
 * @param {{ baseUrl?: string, version?: string }} [options]
 * @returns {string} e.g. "SuSheOnline/2.0.0 ( https://example.org )"
 */
function buildUserAgent({ baseUrl, version = PACKAGE_VERSION } = {}) {
  return `SuSheOnline/${version} ( ${contactUrl(baseUrl)} )`;
}

module.exports = { buildUserAgent, contactUrl, PROJECT_URL };
