/**
 * Artist pictures for the add-album artist list. Name-based searches are
 * isolated by artist ID and normalized name, including while in flight.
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
const { withSignal } = require('../utils/bounded-fetch');
const {
  artistImageNameKey,
  qualifiedArtistCandidates,
} = require('../utils/entity-matching');

const MBID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WIKIDATA_ID_PATTERN = /^Q\d+$/;
const MAX_NAME_LENGTH = 300;
const DAY_MS = 24 * 60 * 60 * 1000;
const FOUND_TTL_MS = 30 * DAY_MS;
const MISSING_TTL_MS = 7 * DAY_MS;
const IMAGE_WIDTH = 250;
const RETRY_IMAGE_WIDTH = 500;
const SOURCES = Object.freeze({ DEEZER: 'deezer', WIKIDATA: 'wikidata' });

/** Deezer answers artists without a photo with an empty-hash placeholder. */
function isDeezerPlaceholder(url) {
  return /\/images\/artist\/\//.test(url);
}

function invalidInput(message) {
  return Object.assign(new Error(message), { status: 400 });
}

/** @typedef {{mbid: string, name: string, fallback?: string, signal?: AbortSignal}} ImageRequest */

/** @param {ImageRequest} request */
function imageIdentity({ mbid, name, fallback }) {
  if (typeof mbid !== 'string' || !MBID_PATTERN.test(mbid)) {
    throw invalidInput('A MusicBrainz artist ID is required');
  }
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > MAX_NAME_LENGTH ||
    name.includes('\0')
  ) {
    throw invalidInput('An artist name is required');
  }
  if (fallback !== undefined && fallback !== SOURCES.WIKIDATA) {
    throw invalidInput('Invalid artist image fallback');
  }
  // Empty names are reserved for MBID-only Wikidata retries. They never
  // replace a name-based result, even if a particular client failed to load it.
  const searchName = fallback ? '' : name.trim();
  return {
    mbid: mbid.toLowerCase(),
    name: searchName,
    nameKey: artistImageNameKey(searchName),
  };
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

  async function fromWikidata(mbid, signal, width) {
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
    return `https://commons.wikimedia.org/wiki/Special:FilePath/${file}?width=${width}`;
  }

  /**
   * Try each source in order. A source that fails (rather than finding
   * nothing) makes a miss temporary, so it is not stored.
   */
  async function lookup({ mbid, name }, signal) {
    let failed = false;
    /** @type {Array<{ source: string, find: () => Promise<string|null> }>} */
    const sources = [];
    if (name)
      sources.push({
        source: SOURCES.DEEZER,
        find: () => fromDeezer(name, signal),
      });
    // A render retry skips Deezer. If the original was already from Commons,
    // request another thumbnail size instead of returning the same broken URL.
    const width = name ? IMAGE_WIDTH : RETRY_IMAGE_WIDTH;
    sources.push({
      source: SOURCES.WIKIDATA,
      find: () => fromWikidata(mbid, signal, width),
    });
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

  async function readCache(identity) {
    try {
      const cached = await repository.find(identity);
      if (!cached) return null;
      const ttl = cached.imageUrl ? FOUND_TTL_MS : MISSING_TTL_MS;
      return new Date(cached.checkedAt).getTime() + ttl > now() ? cached : null;
    } catch (error) {
      logger.warn('Artist image cache read failed', { error: error.message });
      return null;
    }
  }

  async function resolveUncached(identity, signal) {
    const cached = await readCache(identity);
    signal.throwIfAborted();
    if (cached) return { url: cached.imageUrl, source: cached.source };
    const result = await lookup(identity, signal);
    signal.throwIfAborted();
    if (!result.imageUrl && result.failed) return { temporary: true };
    try {
      await repository.save(identity, {
        imageUrl: result.imageUrl,
        source: result.source,
      });
    } catch (error) {
      logger.warn('Artist image cache write failed', { error: error.message });
    }
    return { url: result.imageUrl, source: result.source };
  }

  /**
   * Concurrent requests for one artist share a lookup, which is cancelled
   * once every caller has gone so it stops holding the MusicBrainz queue.
   */
  function shared(key, identity) {
    const existing = pending.get(key);
    if (existing) return existing;
    const controller = new AbortController();
    const current = { controller, consumers: 0, settled: false, promise: null };
    current.promise = resolveUncached(identity, controller.signal).finally(
      () => {
        current.settled = true;
        if (pending.get(key) === current) pending.delete(key);
      }
    );
    pending.set(key, current);
    return current;
  }

  /**
   * @param {ImageRequest} request
   * @returns {Promise<{ url: string|null, source: string|null }|{temporary: true}>}
   */
  async function resolve(request) {
    const { signal } = request;
    const identity = imageIdentity(request);
    signal?.throwIfAborted();
    const key = JSON.stringify([identity.mbid, identity.nameKey]);
    const entry = shared(key, identity);
    entry.consumers++;
    try {
      return await (signal ? withSignal(entry.promise, signal) : entry.promise);
    } finally {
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
