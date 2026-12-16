/**
 * Artist pictures for the add-album artist list, resolved once per MusicBrainz
 * artist and stored for every user.
 *
 * Sources, in order:
 * 1. Deezer artist search: real artist photos, fast, matched on exact name.
 * 2. Wikidata (P18) via the artist's MusicBrainz URL relations. This needs a
 *    MusicBrainz lookup, so it runs at the lowest queue priority and never
 *    delays a user's search or album list.
 *
 * iTunes is deliberately not a source: it has no artist photos, only album
 * artwork, and its per-minute budget is reserved for album covers.
 */

const { normalizeForExternalApi } = require('../utils/normalization');
const { qualifiedArtistCandidates } = require('../utils/entity-matching');

const MBID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WIKIDATA_ID_PATTERN = /^Q\d+$/;
const MAX_NAME_LENGTH = 300;
const DAY_MS = 24 * 60 * 60 * 1000;
const FOUND_TTL_MS = 30 * DAY_MS;
const MISSING_TTL_MS = 7 * DAY_MS;
const IMAGE_WIDTH = 250;
const SOURCES = Object.freeze({ DEEZER: 'deezer', WIKIDATA: 'wikidata' });

/** Deezer answers artists without a photo with an empty-hash placeholder. */
function isDeezerPlaceholder(url) {
  return /\/images\/artist\/\//.test(url);
}

function invalidInput(message) {
  return Object.assign(new Error(message), { status: 400 });
}

/**
 * @param {{
 *   repository: { find: Function, save: Function },
 *   fetch: Function,
 *   mbFetch: Function,
 *   userAgent: string,
 *   logger: any,
 *   now?: () => number,
 * }} deps
 */
function createArtistImageService(deps) {
  const { repository, fetch, mbFetch, userAgent, logger } = deps;
  const now = deps.now || Date.now;
  const headers = { 'User-Agent': userAgent, Accept: 'application/json' };
  /** @type {Map<string, { promise: Promise<any>, controller: AbortController, consumers: number, settled: boolean }>} */
  const pending = new Map();

  async function getJson(url, signal) {
    const response = await fetch(url, { signal, headers });
    if (!response.ok) {
      throw Object.assign(new Error(`HTTP ${response.status}`), {
        status: response.status,
      });
    }
    return response.json();
  }

  async function fromDeezer(name, signal) {
    const query = encodeURIComponent(normalizeForExternalApi(name));
    const data = await getJson(
      `https://api.deezer.com/search/artist?q=${query}&limit=30`,
      signal
    );
    if (data?.error || !Array.isArray(data?.data)) {
      throw new Error('Invalid Deezer response');
    }
    const candidates = qualifiedArtistCandidates(
      name,
      data.data,
      (artist) => artist.name,
      (artist) => artist.id
    );
    for (const artist of candidates) {
      const url = artist.picture_medium || artist.picture_big;
      if (url && !isDeezerPlaceholder(url)) return url;
    }
    return null;
  }

  async function wikidataIdFor(mbid, signal) {
    let response;
    try {
      // The shared queue rejects non-OK responses with their status.
      response = await mbFetch(
        `https://musicbrainz.org/ws/2/artist/${mbid}?inc=url-rels&fmt=json`,
        { signal, headers },
        'low'
      );
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`MusicBrainz HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data?.relations)) {
      throw new Error('Invalid MusicBrainz artist response');
    }
    const relation = data.relations.find(
      (r) => r.type === 'wikidata' && r.url?.resource
    );
    const id = relation?.url.resource.split('/').pop();
    return id && WIKIDATA_ID_PATTERN.test(id) ? id : null;
  }

  async function fromWikidata(mbid, signal) {
    const entity = await wikidataIdFor(mbid, signal);
    if (!entity) return null;
    const data = await getJson(
      `https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${entity}&property=P18&format=json`,
      signal
    );
    // MediaWiki answers errors such as maxlag with HTTP 200 and an `error`
    // body; that is a failure to retry, not "no picture".
    if (data?.error || !data?.claims || typeof data.claims !== 'object') {
      throw new Error('Invalid Wikidata response');
    }
    const filename = data.claims.P18?.[0]?.mainsnak?.datavalue?.value;
    if (typeof filename !== 'string' || !filename) return null;
    const file = encodeURIComponent(filename.replace(/ /g, '_'));
    return `https://commons.wikimedia.org/wiki/Special:FilePath/${file}?width=${IMAGE_WIDTH}`;
  }

  /**
   * Try each source in order. A source that fails (rather than finding
   * nothing) makes a miss temporary, so it is not stored.
   */
  async function lookup(mbid, name, signal) {
    let failed = false;
    /** @type {Array<{ source: string, find: () => Promise<string|null> }>} */
    const sources = [
      { source: SOURCES.DEEZER, find: () => fromDeezer(name, signal) },
      { source: SOURCES.WIKIDATA, find: () => fromWikidata(mbid, signal) },
    ];
    for (const { source, find } of sources) {
      try {
        const imageUrl = await find();
        if (imageUrl) return { imageUrl, source, failed };
      } catch (error) {
        if (signal.aborted) throw error;
        failed = true;
        logger.debug('Artist image source failed', {
          source,
          mbid,
          error: error.message,
        });
      }
    }
    return { imageUrl: null, source: null, failed };
  }

  async function readCache(mbid) {
    try {
      const cached = await repository.find(mbid);
      if (!cached) return null;
      const ttl = cached.imageUrl ? FOUND_TTL_MS : MISSING_TTL_MS;
      return new Date(cached.checkedAt).getTime() + ttl > now() ? cached : null;
    } catch (error) {
      logger.warn('Artist image cache read failed', { error: error.message });
      return null;
    }
  }

  async function resolveUncached(mbid, name, signal) {
    const cached = await readCache(mbid);
    if (cached) return { url: cached.imageUrl, source: cached.source };
    const result = await lookup(mbid, name, signal);
    if (result.imageUrl || !result.failed) {
      repository
        .save(mbid, { imageUrl: result.imageUrl, source: result.source })
        .catch((error) =>
          logger.warn('Artist image cache write failed', {
            error: error.message,
          })
        );
    }
    return { url: result.imageUrl, source: result.source };
  }

  /**
   * Concurrent requests for one artist share a lookup, which is cancelled
   * once every caller has gone so it stops holding the MusicBrainz queue.
   */
  function shared(mbid, name) {
    let entry = pending.get(mbid);
    if (entry) return entry;
    const controller = new AbortController();
    entry = { controller, consumers: 0, settled: false, promise: null };
    const current = entry;
    current.promise = resolveUncached(mbid, name, controller.signal).finally(
      () => {
        current.settled = true;
        if (pending.get(mbid) === current) pending.delete(mbid);
      }
    );
    pending.set(mbid, current);
    return current;
  }

  /**
   * @param {{ mbid: string, name: string, signal?: AbortSignal }} request
   * @returns {Promise<{ url: string|null, source: string|null }>}
   */
  async function resolve({ mbid, name, signal }) {
    if (typeof mbid !== 'string' || !MBID_PATTERN.test(mbid)) {
      throw invalidInput('A MusicBrainz artist ID is required');
    }
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > MAX_NAME_LENGTH
    ) {
      throw invalidInput('An artist name is required');
    }
    const key = mbid.toLowerCase();
    const entry = shared(key, name.trim());
    entry.consumers++;
    let onAbort;
    try {
      return await Promise.race([
        entry.promise,
        new Promise((_resolve, reject) => {
          onAbort = () => reject(signal.reason);
          if (signal?.aborted) onAbort();
          signal?.addEventListener('abort', onAbort, { once: true });
        }),
      ]);
    } finally {
      signal?.removeEventListener('abort', onAbort);
      entry.consumers--;
      if (!entry.consumers && !entry.settled) {
        if (pending.get(key) === entry) pending.delete(key);
        entry.controller.abort(
          Object.assign(new Error('No interested clients'), {
            name: 'AbortError',
          })
        );
      }
    }
  }

  return { resolve };
}

module.exports = {
  createArtistImageService,
  isDeezerPlaceholder,
  FOUND_TTL_MS,
  MISSING_TTL_MS,
};
