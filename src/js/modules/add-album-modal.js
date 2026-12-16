// Add Album modal: MusicBrainz artist/album search, manual entry and adding the
// chosen release to the current list. Loaded lazily on first use.
import { isMobileViewport } from '../utils/viewport.js';
import { createModal } from './modal-factory.js';
import { APP_ACTIONS, defineAppAction } from './app-actions.js';
import { isAlbumInList } from '../utils/album-list-utils.js';
import { showToast } from './toast.js';
import { checkAndPromptSimilar } from './similar-album-modal.js';
import { createAlbumListAdder } from './album-list-add.js';
import { createArtistDiscography } from './artist-discography.js';
import {
  createAlbumCoverLoader,
  createAlbumCoverObserver,
} from './album-cover-loader.js';
import {
  hasNonLatinCharacters,
  formatArtistDisplayName,
} from './musicbrainz-artist-name.js';
import {
  albumRowHTML,
  albumRowLabel,
  artistRowHTML,
  countLabel,
  coverPlaceholderHTML,
  coverSpinnerHTML,
  createListMembership,
  typeFilterHTML,
  typeFilterOptions,
} from './add-album-modal-view.js';
import {
  getCurrentListId,
  getCurrentListName,
  getListData,
  setListData,
  isViewingRecommendations,
  getCurrentRecommendationsYear,
  getAvailableCountries,
} from './app-state.js';
import { apiCall } from './api-client.js';
import {
  saveList,
  getListSaveState,
  displayAlbums,
  selectRecommendations,
} from './list-actions.js';
import { showReasoningModal } from './modals.js';
import { createArtistImageLoader } from './artist-image-loader.js';
import {
  createMusicBrainzClient,
  providerFailureMessage,
} from './musicbrainz-client.js';
import {
  albumSearchEndpoint,
  artistSearchEndpoint,
  formatArtistCredit,
} from '../utils/musicbrainz-query.js';

const musicBrainz = createMusicBrainzClient();

// ============================================================================
// SHARED HELPERS
// ============================================================================

/**
 * Merge album metadata to the canonical albums table (fire-and-forget).
 * @param {Object} album - Album with album_id, artist, album, cover_image, cover_image_format, tracks
 */
async function mergeMetadataToCanonical(album) {
  try {
    await apiCall('/api/albums/merge-metadata', {
      method: 'POST',
      body: JSON.stringify({
        album_id: album.album_id,
        artist: album.artist,
        album: album.album,
        cover_image: album.cover_image,
        cover_image_format: album.cover_image_format,
        tracks: album.tracks,
      }),
    });
  } catch (err) {
    console.warn('Failed to merge album metadata:', err);
  }
}

/**
 * Resolve an album against similar/canonical records and deduplicate.
 *
 * Returns `{ resolved, cancelled, alreadyInList }` where `resolved` is the
 * album object to add (with remapped IDs if user chose "use existing"),
 * `cancelled` is true when the user dismisses the modal, and
 * `alreadyInList` is true when the canonical album is already present
 * (metadata merge is done automatically in that case).
 *
 * @param {Object} album - Raw album to add
 * @param {Array} currentListData - Current list albums
 * @param {() => boolean} isCurrent - Whether this add still owns the modal
 * @returns {Promise<{resolved: Object|null, cancelled: boolean, alreadyInList: boolean, usedExisting: boolean}>}
 */
async function resolveAndDedup(album, currentListData, isCurrent) {
  // Exact duplicate check
  if (isAlbumInList(album, currentListData)) {
    return {
      resolved: null,
      cancelled: false,
      alreadyInList: true,
      usedExisting: false,
    };
  }

  // Fuzzy similar-album check
  const similarCheck = await checkAndPromptSimilar(album, isCurrent);

  if (!isCurrent() || similarCheck.action === 'cancelled') {
    return {
      resolved: null,
      cancelled: true,
      alreadyInList: false,
      usedExisting: false,
    };
  }

  let resolved = album;
  let usedExisting = false;

  if (similarCheck.action === 'use_existing' && similarCheck.album) {
    // Remap to canonical album identity
    resolved = {
      ...album,
      album_id: similarCheck.album.album_id,
      artist: similarCheck.album.artist,
      album: similarCheck.album.album,
    };
    usedExisting = true;

    // Canonical album may already be in list — merge metadata and bail
    if (isAlbumInList(resolved, currentListData)) {
      await mergeMetadataToCanonical({
        ...resolved,
        cover_image: album.cover_image,
        cover_image_format: album.cover_image_format,
        tracks: album.tracks,
      });
      return {
        resolved: null,
        cancelled: false,
        alreadyInList: true,
        usedExisting: true,
      };
    }
  }

  return { resolved, cancelled: false, alreadyInList: false, usedExisting };
}

/**
 * Normalise a MusicBrainz partial date to a full YYYY-MM-DD string that can
 * be compared lexicographically. Year-only dates map to Dec-31, year-month
 * dates map to the last day of that month, and full dates pass through.
 *
 * @param {string} dateStr - A date in "YYYY", "YYYY-MM", or "YYYY-MM-DD" format
 * @returns {string} A full "YYYY-MM-DD" string
 */
function toComparableDate(dateStr) {
  if (dateStr.length === 4) {
    return `${dateStr}-12-31`;
  }
  if (dateStr.length === 7) {
    const [year, month] = dateStr.split('-');
    const lastDay = new Date(parseInt(year), parseInt(month), 0).getDate();
    return `${dateStr}-${lastDay.toString().padStart(2, '0')}`;
  }
  return dateStr;
}

let searchMode = 'artist';

// Global abort controller for artist image searches - aborted when user selects an artist
let artistImageAbortController = null;

// =============================================================================
// ARTIST IMAGES
// The server resolves and stores one picture per MusicBrainz artist (Deezer,
// then Wikidata), so the browser makes a single request per artist row.
// =============================================================================

// The server may need a low-priority MusicBrainz lookup for the Wikidata
// fallback, so allow it more time than a direct provider call.
const ARTIST_IMAGE_TIMEOUT_MS = 15000;

const artistImageProviders = [
  {
    name: 'SuShe',
    search: async (artistName, artistId, signal, excluded) => {
      if (!artistId) return null;
      const params = new URLSearchParams({ mbid: artistId, name: artistName });
      if (excluded.size) params.set('fallback', 'wikidata');
      const response = await fetch(`/api/artist-image?${params}`, {
        signal,
        credentials: 'same-origin',
      });
      if (!response.ok) throw new Error(`Artist image HTTP ${response.status}`);
      const data = await response.json();
      if (!data || typeof data !== 'object' || !('url' in data))
        throw new Error('Invalid artist image response');
      const url = typeof data.url === 'string' ? data.url : null;
      return url && !excluded.has(url) ? url : null;
    },
  },
];

const artistImageLoader = createArtistImageLoader(artistImageProviders, {
  timeoutMs: ARTIST_IMAGE_TIMEOUT_MS,
  fastProviderTimeoutMs: ARTIST_IMAGE_TIMEOUT_MS,
});
const searchArtistImageRacing = artistImageLoader.search;

// =============================================================================
// COVER ART PROVIDER SYSTEM
// CAA starts immediately; iTunes is hedged after 500ms. First verified cover wins.
// =============================================================================

const albumCoverLoader = createAlbumCoverLoader();

const albumCoverRenders = new WeakMap();

// A verified URL can still require a fresh network request in the actual row.
function loadAlbumCover(
  imgElement,
  artistName,
  albumTitle,
  releaseGroupId,
  album,
  request
) {
  let active = true;
  let clearRender = () => {};
  const cancel = () => {
    active = false;
    clearRender();
    request.signal.removeEventListener('abort', cancel);
    if (albumCoverRenders.get(imgElement) === cancel)
      albumCoverRenders.delete(imgElement);
  };
  const identity = {
    artist: artistName,
    title: albumTitle,
    id: releaseGroupId,
  };
  const isCurrent = () =>
    active &&
    !request.signal.aborted &&
    isSearchRequestCurrent(request) &&
    imgElement?.isConnected &&
    imgElement.parentElement;
  if (!isCurrent()) return;
  albumCoverRenders.get(imgElement)?.();
  albumCoverRenders.set(imgElement, cancel);
  request.signal.addEventListener('abort', cancel, { once: true });
  const attempt = async (excluded = new Set()) => {
    try {
      const coverUrl =
        (!excluded.size &&
          (album.coverArt || albumCoverLoader.peek(identity))) ||
        (await albumCoverLoader.search(identity, request.signal, excluded));

      if (!isCurrent()) return cancel();
      if (coverUrl && imgElement && imgElement.parentElement) {
        // Store the cover URL for later use
        album.coverArt = coverUrl;
        let settled = false;
        const finish = (loaded) => {
          if (settled) return;
          clearRender();
          if (!isCurrent()) return cancel();
          if (loaded) {
            albumCoverLoader.seed(identity, coverUrl);
            return cancel();
          }
          imgElement.removeAttribute('src');
          albumCoverLoader.evict(identity);
          delete album.coverArt;
          if (excluded.size) {
            showCoverPlaceholder(imgElement);
            return cancel();
          }
          attempt(new Set([coverUrl]));
        };
        const timer = setTimeout(() => finish(false), 3000);
        clearRender = () => {
          settled = true;
          clearTimeout(timer);
          imgElement.onload = null;
          imgElement.onerror = null;
          clearRender = () => {};
        };
        imgElement.onload = () => finish(true);
        imgElement.onerror = () => finish(false);
        // Remove loading state and set the verified image
        imgElement.parentElement.classList.remove('is-loading');
        imgElement.src = coverUrl;
      } else {
        // No provider found a working image
        showCoverPlaceholder(imgElement);
        cancel();
      }
    } catch (error) {
      if (!isCurrent()) return cancel();
      console.warn(
        `📊 [COVER] Failed to load cover for "${albumTitle}":`,
        error.message
      );
      showCoverPlaceholder(imgElement);
      cancel();
    }
  };
  return attempt();
}

// =============================================================================
// LAZY IMAGE LOADING
// Defer artist-image and album-cover fetches until the row nears the viewport.
// Avoids firing dozens-to-hundreds of image/API requests (and, for artist
// images, rate-limited MusicBrainz queue traffic) for rows never scrolled to.
// =============================================================================

let albumCoverObserver = null;
let artistImageObserver = null;

/**
 * Create a one-shot lazy loader backed by an IntersectionObserver.
 * `loadFn(ctx)` runs once, the first time the observed element nears the root.
 * Falls back to eager loading where IntersectionObserver is unavailable.
 *
 * @param {(ctx: any) => void} loadFn - Called once per element when it nears view
 * @param {Element|null} root - Scroll container to observe within (null = viewport)
 * @returns {{ observe: (el: Element, ctx: any) => void, disconnect: () => void }}
 */
function createLazyLoader(loadFn, root = null) {
  if (typeof IntersectionObserver === 'undefined') {
    return { observe: (_el, ctx) => loadFn(ctx), disconnect() {} };
  }

  const ctxByEl = new WeakMap();
  const observer = new IntersectionObserver(
    (entries, obs) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        obs.unobserve(entry.target);
        const ctx = ctxByEl.get(entry.target);
        ctxByEl.delete(entry.target);
        if (ctx) loadFn(ctx);
      }
    },
    { root, rootMargin: '300px 0px' }
  );

  return {
    observe(el, ctx) {
      ctxByEl.set(el, ctx);
      observer.observe(el);
    },
    disconnect() {
      observer.disconnect();
    },
  };
}

/** Scroll container that wraps the artist/album result lists. */
function resultsScrollRoot() {
  return (
    modalElements.albumResults?.parentElement ||
    modalElements.artistResults?.parentElement ||
    null
  );
}

/** Replace the album-cover lazy loader, disconnecting any previous one. */
function resetAlbumCoverObserver() {
  if (albumCoverObserver) albumCoverObserver.disconnect();
  albumCoverObserver = createAlbumCoverObserver(
    (ctx) =>
      loadAlbumCover(
        ctx.img,
        ctx.artistName,
        ctx.albumTitle,
        ctx.releaseGroupId,
        ctx.album,
        ctx.request
      ),
    (ctx) =>
      ctx.album.coverArt ||
      albumCoverLoader.peek({
        artist: ctx.artistName,
        title: ctx.albumTitle,
        id: ctx.releaseGroupId,
      }),
    resultsScrollRoot()
  );
}

/** Replace the artist-image lazy loader, disconnecting any previous one. */
function resetArtistImageObserver() {
  if (artistImageObserver) artistImageObserver.disconnect();
  artistImageObserver = createLazyLoader(
    loadArtistImageInto,
    resultsScrollRoot()
  );
}

/** Stop all pending lazy image work (e.g. when the modal closes). */
function disconnectImageObservers() {
  if (albumCoverObserver) albumCoverObserver.disconnect();
  if (artistImageObserver) artistImageObserver.disconnect();
  albumCoverObserver = null;
  artistImageObserver = null;
}

// Modal management
let currentArtist = null;
let modal = null;
let modalElements = {};
let addAlbumController = null;
let currentLoadingController = null;
let albumModalSession = 0;
let albumListAdder = null;
let currentArtistResults = [];
let searchEmptyHTML = '';
let directAlbumSelection = 0;

function captureAlbumAddContext() {
  const listId = getCurrentListId();
  const session = albumModalSession;
  const request = currentLoadingController;
  // Row clicks share the search controller so other covers keep loading.
  // The selection must still own the add after the async similarity check.
  const selection = directAlbumSelection;
  return {
    listId,
    isCurrent: () =>
      session === albumModalSession &&
      selection === directAlbumSelection &&
      request === currentLoadingController &&
      getCurrentListId() === listId &&
      !modal.classList.contains('hidden'),
  };
}

function persistAlbumAddition(album, context) {
  albumListAdder ||= createAlbumListAdder({
    getCurrentListId,
    getListData,
    setListData,
    resolveAndDedup,
    isAlbumInList,
    saveList,
    getListSaveState,
    apiCall,
    displayAlbums,
    closeAddAlbumModal,
    showToast,
  });
  return albumListAdder.add(album, context);
}
// A request owns its results until the next search, selection or view change.
function invalidateSearchWork() {
  currentLoadingController?.abort();
  currentLoadingController = null;
  artistImageAbortController?.abort();
  artistImageAbortController = null;
  disconnectImageObservers();
  currentArtist = null;
}

function beginSearchRequest() {
  invalidateSearchWork();
  currentLoadingController = new AbortController();
  return currentLoadingController;
}

function isSearchRequestCurrent(request) {
  return (
    !!request && request === currentLoadingController && !request.signal.aborted
  );
}

// MusicBrainz is the authoritative metadata source; covers load independently.
const getArtistDiscography = createArtistDiscography((...args) =>
  rateLimitedFetch(...args)
);
async function searchArtistAlbums(artistName, artistId, signal, offset = 0) {
  const { groups, nextOffset } = await getArtistDiscography(
    artistId,
    signal,
    offset
  );
  const todayStr = new Date().toISOString().split('T')[0];
  const albums = groups
    .filter((rg) => {
      const primaryType = rg['primary-type'];
      const releaseDate = rg['first-release-date'];
      return (
        (primaryType === 'Album' || primaryType === 'EP') &&
        (rg['secondary-types'] || []).length === 0 &&
        releaseDate &&
        toComparableDate(releaseDate) <= todayStr
      );
    })
    .map((rg) => ({
      title: rg.title,
      releaseDate: rg['first-release-date'],
      type: rg['primary-type'],
      releaseGroupId: rg.id,
      artistName,
      source: 'MusicBrainz',
    }));
  albums.sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
  return { name: 'MusicBrainz', albums, nextOffset };
}

// Browser Connection Optimization
function warmupConnections() {
  const cdns = [
    'https://coverartarchive.org', // Cover Art Archive (redirector)
    'https://archive.org', // Actual image host after CAA redirect
    'https://is1-ssl.mzstatic.com', // Apple/iTunes image CDN
    'https://e-cdns-images.dzcdn.net', // Deezer artist images CDN
    'https://commons.wikimedia.org', // Wikidata artist images
  ];

  cdns.forEach((origin) => {
    const existingLink = document.querySelector(`link[href="${origin}"]`);
    if (!existingLink) {
      const link = document.createElement('link');
      link.rel = 'preconnect';
      link.href = origin;
      link.crossOrigin = 'anonymous';
      document.head.appendChild(link);
    }
  });
}

// Fetch via the server's MusicBrainz proxy (rate limiting handled there).
// priority: 'high' (user searches), 'normal' (displayed data), 'low' (background)
function rateLimitedFetch(endpoint, priority = 'normal', signal = null) {
  return musicBrainz.fetchJson(endpoint, priority, signal);
}

// Search for artists
async function searchArtists(query, signal) {
  // Search results already carry aliases and tags; `inc` has no effect here.
  // HIGH priority: user-initiated search
  const data = await rateLimitedFetch(
    artistSearchEndpoint(query),
    'high',
    signal
  );
  if (!Array.isArray(data.artists)) {
    throw new Error('Invalid MusicBrainz artist response');
  }
  return data.artists;
}

// Add this function to sort and prioritize search results
function prioritizeSearchResults(artists, searchQuery) {
  const query = searchQuery.toLowerCase();

  return artists
    .map((artist) => {
      let score = 0;
      const displayName = formatArtistDisplayName(artist);

      // HIGHEST priority: MusicBrainz native score (includes popularity/quality)
      // This score is typically 0-100, multiply by 10 to make it most significant
      if (artist.score) {
        score += artist.score * 10;
      }

      // Popularity indicators: Tags count (more tags = better documented = more popular)
      if (artist.tags && Array.isArray(artist.tags)) {
        const tagBonus = Math.min(artist.tags.length * 5, 50);
        score += tagBonus;
      }

      // Popularity indicator: Has Wikidata link (well-documented artists)
      // Note: We don't have this in search results, but keeping for future enhancement

      // High priority: Exact name match in Latin
      if (artist.name.toLowerCase() === query) {
        score += 100;
      }

      // High priority: Latin script name
      if (!hasNonLatinCharacters(artist.name)) {
        score += 50;
      }

      // Medium priority: Has Latin transliteration
      if (
        displayName.primary !== displayName.original &&
        !displayName.warning
      ) {
        score += 30;
      }

      // Medium priority: Name contains search query
      if (artist.name.toLowerCase().includes(query)) {
        score += 20;
      }

      // Low priority: Disambiguation contains query
      if (
        artist.disambiguation &&
        artist.disambiguation.toLowerCase().includes(query)
      ) {
        score += 10;
      }

      const result = { ...artist, _searchScore: score };

      console.debug(
        `Artist: "${artist.name}"${artist.disambiguation ? ` (${artist.disambiguation})` : ''} - Score: ${score.toFixed(0)} (MB: ${artist.score || 0}, Tags: ${artist.tags?.length || 0})`
      );

      return result;
    })
    .sort((a, b) => b._searchScore - a._searchScore);
}

// Convert date to year format
function formatReleaseDate(date) {
  if (!date) return '';
  return date.split('-')[0];
}

// Show placeholder when no cover art is available
function showCoverPlaceholder(imgElement) {
  if (imgElement && imgElement.parentElement) {
    imgElement.parentElement.classList.remove('is-loading');
    imgElement.parentElement.innerHTML = coverPlaceholderHTML();
  }
}

// =============================================================================
// VIEW: trail band, rows and the type filter (markup in add-album-modal-view.js)
// =============================================================================

/** Albums of the list being added to; recommendations have no list to check. */
function currentListMembership() {
  if (isViewingRecommendations()) return createListMembership(null);
  return createListMembership(getListData(getCurrentListId()));
}

/** Header line naming where the album will go. */
function updateAddTarget() {
  const target = modalElements.addTarget;
  if (!target) return;
  const year = getCurrentRecommendationsYear();
  target.textContent =
    isViewingRecommendations() && year
      ? `· Recommendations ${year}`
      : `· ${getCurrentListName() || 'this list'}`;
}

/**
 * The band under the search: an optional back link, where you are, and the
 * release-type chips for album results. `back` is 'artists', 'search' or null.
 */
function setTrail({ back = null, label = '', types = null } = {}) {
  const el = modalElements;
  if (!el.trail) return;
  el.trail.classList.toggle('hidden', !label);
  el.backToArtists?.classList.toggle('hidden', back !== 'artists');
  el.backToSearch?.classList.toggle('hidden', back !== 'search');
  el.trailSep?.classList.toggle('hidden', !back);
  if (el.trailLabel) el.trailLabel.textContent = label;
  setTypeFilter(types ? typeFilterOptions(types) : []);
}

function setTypeFilter(options, active = 'all') {
  const filter = modalElements.typeFilter;
  if (modalElements.albumList) modalElements.albumList.dataset.filter = active;
  if (!filter) return;
  filter.classList.toggle('hidden', options.length === 0);
  filter.innerHTML = typeFilterHTML(options, active);
}

// Update the chips in place so a keyboard user keeps focus on the chip.
function onTypeFilterClick(event) {
  const chip = event.target.closest?.('[data-filter]');
  if (!chip) return;
  modalElements.albumList.dataset.filter = chip.dataset.filter;
  modalElements.typeFilter.querySelectorAll('[data-filter]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn === chip));
  });
}

/**
 * Build one album result row. The row is the button; rows already in the
 * list render as disabled and never call `onSelect`.
 */
function createAlbumRow(row, onSelect) {
  const el = document.createElement('div');
  el.className = 'add-album-row';
  el.dataset.albumIndex = row.index;
  el.dataset.albumId = row.releaseGroupId;
  el.dataset.type = row.type || '';
  el.innerHTML = albumRowHTML(row);
  el.setAttribute('role', 'button');
  el.setAttribute('aria-label', albumRowLabel(row));
  if (row.inList) {
    el.setAttribute('aria-disabled', 'true');
    return el;
  }
  el.tabIndex = 0;
  el.onclick = onSelect;
  el.onkeydown = (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onSelect();
  };
  return el;
}

/** Swap a row's cover for a spinner while its album is being added. */
function showRowBusy(albumEl) {
  const cover = albumEl.querySelector('.album-cover-container');
  if (!cover) return null;
  cover.classList.remove('is-loading');
  cover.innerHTML = coverSpinnerHTML();
  return cover;
}

function isNewRelease(date) {
  return !!date && date.startsWith(new Date().getFullYear().toString());
}

async function performSearch() {
  const query = modalElements.artistSearchInput.value.trim();
  const mode = searchMode;
  clearSearchResults();
  if (!query) {
    showToast(
      `Please enter ${searchMode === 'artist' ? 'an artist' : 'an album'} name`,
      'error'
    );
    return;
  }

  const request = beginSearchRequest();
  showLoading();

  try {
    if (mode === 'artist') {
      const artists = await searchArtists(query, request.signal);
      if (!isSearchRequestCurrent(request)) return;

      if (artists.length === 0) {
        modalElements.searchLoading.classList.add('hidden');
        modalElements.searchEmpty.classList.remove('hidden');
        modalElements.searchEmpty.innerHTML =
          '<p>No artists found. Try a different search.</p>';
        return;
      }

      // Prioritize results to show Latin-script and better matches first
      const prioritizedArtists = prioritizeSearchResults(artists, query);
      await displayArtistResults(prioritizedArtists);
    } else {
      // Album search mode
      const albums = await searchAlbums(query, request.signal);
      if (!isSearchRequestCurrent(request)) return;

      if (albums.length === 0) {
        modalElements.searchLoading.classList.add('hidden');
        modalElements.searchEmpty.classList.remove('hidden');
        modalElements.searchEmpty.innerHTML =
          '<p>No albums found. Try a different search.</p>';
        return;
      }

      await displayDirectAlbumResults(albums, request);
    }
  } catch (error) {
    if (!isSearchRequestCurrent(request) || error.name === 'AbortError') return;
    console.warn(`Searching ${mode}s failed:`, error);
    const message = providerFailureMessage(error);
    showToast(message, 'error');
    modalElements.searchLoading.classList.add('hidden');
    modalElements.searchEmpty.classList.remove('hidden');
    modalElements.searchEmpty.textContent = message;
  }
}

async function displayDirectAlbumResults(releaseGroups, request) {
  if (!isSearchRequestCurrent(request)) return;
  showAlbumResults();
  modalElements.albumList.innerHTML = '';
  setTrail({
    label: countLabel(releaseGroups.length, 'album'),
    types: releaseGroups.map((rg) => rg['primary-type']),
  });

  resetAlbumCoverObserver();
  const membership = currentListMembership();

  releaseGroups.forEach((rg, index) => {
    const artistCredits = rg['artist-credit'] || [];
    const artistDisplay = formatArtistCredit(artistCredits);

    // Store artist info for album addition
    rg._artistDisplay = artistDisplay;
    rg._artistCredit = artistCredits[0]; // Use first artist for metadata

    const albumEl = createAlbumRow(
      {
        title: rg.title,
        artist: artistDisplay,
        year: formatReleaseDate(rg['first-release-date']),
        type: rg['primary-type'],
        releaseGroupId: rg.id,
        index,
        isNew: isNewRelease(rg['first-release-date']),
        inList: membership.has({
          id: rg.id,
          artist: artistDisplay,
          title: rg.title,
        }),
      },
      async () => {
        if (!isSearchRequestCurrent(request)) return;
        // The last album clicked wins. Unlike starting a new search, this
        // keeps the other rows' covers loading.
        const selection = ++directAlbumSelection;
        const existingImg = albumEl
          .querySelector('.album-cover-container')
          ?.querySelector?.('img');

        // Capture the cover URL if image successfully loaded
        if (
          existingImg &&
          existingImg.src &&
          !existingImg.src.startsWith('data:') &&
          !rg.coverArt
        ) {
          rg.coverArt = existingImg.src;
        }
        showRowBusy(albumEl);

        const primaryArtist = artistCredits[0];
        let country;
        try {
          country = await primaryArtistCountry(artistCredits, request.signal);
        } catch (_aborted) {
          return;
        }
        if (
          !isSearchRequestCurrent(request) ||
          selection !== directAlbumSelection
        )
          return;

        currentArtist = {
          name: artistDisplay,
          id: primaryArtist?.artist?.id || null,
          country,
        };

        addAlbumToList(rg);
      }
    );

    modalElements.albumList.appendChild(albumEl);

    // Lazy-load the cover via the provider system once the row nears view
    const img = albumEl.querySelector('img');
    if (img) {
      albumCoverObserver.observe(img, {
        img,
        artistName: artistDisplay,
        albumTitle: rg.title,
        releaseGroupId: rg.id,
        album: rg,
        request,
      });
    }
  });
}

// Initialize modal
function initializeAddAlbumFeature() {
  modal = document.getElementById('addAlbumModal');

  if (!modal) {
    console.error('Add album modal not found');
    return;
  }

  // Single set of modal elements - no more mobile/desktop separation
  modalElements = {
    artistSearchInput: document.getElementById('artistSearchInput'),
    searchArtistBtn: document.getElementById('searchArtistBtn'),
    closeModalBtn: document.getElementById('closeModalBtn'),
    headerBack: document.getElementById('addAlbumHeaderBack'),
    addTarget: document.getElementById('addAlbumTarget'),
    trail: document.getElementById('addAlbumTrail'),
    trailSep: document.getElementById('addAlbumTrailSep'),
    trailLabel: document.getElementById('addAlbumTrailLabel'),
    typeFilter: document.getElementById('addAlbumTypeFilter'),
    searchFooter: document.getElementById('addAlbumSearchFooter'),
    manualFooter: document.getElementById('addAlbumManualFooter'),
    artistResults: document.getElementById('artistResults'),
    albumResults: document.getElementById('albumResults'),
    artistList: document.getElementById('artistList'),
    albumList: document.getElementById('albumList'),
    searchLoading: document.getElementById('searchLoading'),
    searchEmpty: document.getElementById('searchEmpty'),
    backToArtists: document.getElementById('backToArtists'),
    searchSection: document.getElementById('searchSection'),
    manualEntryBtn: document.getElementById('manualEntryBtn'),
    manualEntryForm: document.getElementById('manualEntryForm'),
    backToSearch: document.getElementById('backToSearch'),
    form: document.getElementById('manualAlbumForm'),
    coverArtInput: document.getElementById('manualCoverArt'),
    coverPreview: document.getElementById('coverPreview'),
    countrySelect: document.getElementById('manualCountry'),
    cancelBtn: document.getElementById('cancelManualEntry'),
  };
  searchEmptyHTML = modalElements.searchEmpty?.innerHTML || '';

  // Check if all essential elements exist
  const essentialElements = [
    'closeModalBtn',
    'searchArtistBtn',
    'artistSearchInput',
  ];
  const missingElements = essentialElements.filter((el) => !modalElements[el]);

  if (missingElements.length > 0) {
    console.error('Missing essential modal elements:', missingElements);
    return;
  }

  modalElements.closeModalBtn.onclick = closeAddAlbumModal;
  // Phones: the header arrow steps back like the trail's back link, and
  // closes when there is nowhere to go back to.
  if (modalElements.headerBack) {
    modalElements.headerBack.onclick = () => {
      const back = [modalElements.backToSearch, modalElements.backToArtists]
        .filter(Boolean)
        .find((btn) => !btn.classList.contains('hidden'));
      if (back) back.onclick();
      else closeAddAlbumModal();
    };
  }
  if (modalElements.typeFilter) {
    modalElements.typeFilter.onclick = onTypeFilterClick;
  }

  // Backdrop, Escape, scroll lock and focus trap via the shared controller. The
  // in-flight search aborts and the modal state resets on close (all paths).
  addAlbumController = createModal({
    element: modal,
    backdrop: modal,
    label: 'Add album',
    initialFocus: '#artistSearchInput',
    onClose: () => {
      resetModalState();
    },
  });

  // Search functionality - same for both mobile and desktop
  modalElements.searchArtistBtn.onclick = performSearch;
  modalElements.artistSearchInput.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      performSearch();
    }
  };

  // Back to artists button
  if (modalElements.backToArtists) {
    modalElements.backToArtists.onclick = () => {
      invalidateSearchWork();
      displayArtistResults(currentArtistResults);
      modalElements.albumResults.classList.add('hidden');
    };
  }

  // Manual entry handlers - unified
  if (modalElements.manualEntryBtn) {
    modalElements.manualEntryBtn.onclick = showManualEntryForm;
  }

  if (modalElements.backToSearch) {
    modalElements.backToSearch.onclick = hideManualEntryForm;
  }

  if (modalElements.cancelBtn) {
    modalElements.cancelBtn.onclick = hideManualEntryForm;
  }

  if (modalElements.form) {
    modalElements.form.onsubmit = handleManualSubmit;
  }

  if (modalElements.coverArtInput) {
    modalElements.coverArtInput.onchange = handleCoverArtUpload;
    setupCoverDropzone();
  }

  // Initialize search mode toggle - unified buttons
  const searchModeButtons = document.querySelectorAll('.search-mode-btn');
  searchModeButtons.forEach((btn) => {
    btn.onclick = () => updateSearchMode(btn.dataset.mode);
  });

  // Populate country dropdown
  populateCountryDropdown();

  // Handle window resize to ensure proper modal behavior
  let resizeTimeout;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(() => {
      // Re-setup handlers if needed after resize
      if (!modal.classList.contains('hidden')) {
        // Ensure proper modal styling based on new viewport
        const isMobile = isMobileViewport();
        modal.style.overflow = isMobile ? 'hidden' : '';
      }
    }, 250);
  });
}

const SEARCH_PLACEHOLDERS = {
  artist: 'Search for an artist…',
  album: 'Search for an album title…',
};

/** Reflect `searchMode` on the tabs and the input placeholder. */
function syncSearchModeUI() {
  document.querySelectorAll('.search-mode-btn').forEach((btn) => {
    const isActive = btn.dataset.mode === searchMode;
    btn.classList.toggle('active', isActive);
    btn.setAttribute?.('aria-pressed', String(isActive));
  });
  if (modalElements.artistSearchInput) {
    modalElements.artistSearchInput.placeholder =
      SEARCH_PLACEHOLDERS[searchMode];
  }
}

function updateSearchMode(mode) {
  searchMode = mode;
  syncSearchModeUI();
  clearSearchResults();
}

// Unified function to clear search results
function clearSearchResults() {
  invalidateSearchWork();
  currentArtistResults = [];
  modalElements.artistResults.classList.add('hidden');
  modalElements.albumResults.classList.add('hidden');
  modalElements.searchLoading.classList.add('hidden');
  modalElements.searchEmpty.classList.remove('hidden');
  modalElements.searchEmpty.innerHTML = searchEmptyHTML;
  modalElements.artistList.innerHTML = '';
  modalElements.albumList.innerHTML = '';
  setTrail();
}

// Unified manual entry form functions

// Unified open modal function
function openAddAlbumModal() {
  const currentListId = getCurrentListId();

  console.log(
    'openAddAlbumModal called, currentList:',
    currentListId,
    'recommendations year:',
    getCurrentRecommendationsYear(),
    'modal:',
    modal
  );

  // Allow opening if we have a list OR if we're viewing recommendations
  if (!currentListId && !getCurrentRecommendationsYear()) {
    console.log('No list or recommendations selected, showing toast');
    showToast('Please select a list first', 'error');
    return;
  }

  if (!modal) {
    console.error('Modal element not found!');
    showToast('Error: Modal not initialized', 'error');
    return;
  }

  // Warm up connections
  warmupConnections();

  console.log('Opening modal...');
  updateAddTarget();
  addAlbumController.open();

  // Reset search mode to artist when opening the modal
  searchMode = 'artist';
  updateSearchMode('artist');

  // Clear the search input (the controller has moved focus into it)
  if (modalElements.artistSearchInput) {
    modalElements.artistSearchInput.value = '';
  }

  resetModalState();

  // Populate country dropdown when modal opens
  populateCountryDropdown();
}
defineAppAction(APP_ACTIONS.OPEN_ADD_ALBUM, openAddAlbumModal);

// Unified close modal function

// Unified display functions that handle both mobile and desktop layouts

// New functions for manual entry
function showManualEntryForm() {
  albumModalSession++;
  clearSearchResults();
  // Hide all other views
  modalElements.artistResults.classList.add('hidden');
  modalElements.albumResults.classList.add('hidden');
  modalElements.searchLoading.classList.add('hidden');
  modalElements.searchEmpty.classList.add('hidden');

  setManualView(true);
  setTrail({ back: 'search', label: 'Add manually' });

  // Reset form
  modalElements.form.reset();
  resetCoverPreview();

  // Populate country dropdown (in case it wasn't populated yet)
  populateCountryDropdown();
}

function hideManualEntryForm() {
  albumModalSession++;
  setManualView(false);
  setTrail();
  modalElements.searchEmpty.classList.remove('hidden');

  // Reset form
  modalElements.form.reset();
  resetCoverPreview();
}

/** Switch the search UI (search box, footer link) for the manual-entry form. */
function setManualView(manual) {
  modalElements.searchSection?.classList.toggle('hidden', manual);
  modalElements.manualEntryForm?.classList.toggle('hidden', !manual);
  modalElements.searchFooter?.classList.toggle('hidden', manual);
  modalElements.manualFooter?.classList.toggle('hidden', !manual);
}

function populateCountryDropdown() {
  const select = modalElements.countrySelect;

  if (!select) return;

  // Clear existing options except the first one
  while (select.options.length > 1) {
    select.remove(1);
  }

  const availableCountries = getAvailableCountries();
  if (Array.isArray(availableCountries)) {
    availableCountries.forEach((country) => {
      const option = document.createElement('option');
      option.value = country;
      option.textContent = country;
      select.appendChild(option);
    });
  }
}

function resetCoverPreview() {
  if (!modalElements.coverPreview) return;
  modalElements.coverPreview.innerHTML = `
    <span class="add-album-dropzone-empty">
      <i class="fas fa-image" aria-hidden="true"></i>
      <span>${isMobileViewport() ? 'Add cover' : 'Drop image or choose file'}</span>
    </span>`;
}

/** Let an image be dropped on the cover preview as well as chosen. */
function setupCoverDropzone() {
  const zone = modalElements.coverPreview;
  const input = modalElements.coverArtInput;
  if (!zone?.addEventListener || !input) return;
  const setOver = (over) => zone.classList.toggle('is-dragover', over);
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    setOver(true);
  });
  zone.addEventListener('dragleave', () => setOver(false));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    setOver(false);
    if (!e.dataTransfer?.files?.length) return;
    input.files = e.dataTransfer.files;
    handleCoverArtUpload({ target: input });
  });
}

async function handleCoverArtUpload(e) {
  const file = e.target.files[0];
  if (!file) return;

  // Validate file size (5MB max)
  if (file.size > 5 * 1024 * 1024) {
    showToast('Image file size must be less than 5MB', 'error');
    e.target.value = '';
    return;
  }

  // Validate file type
  if (!file.type.startsWith('image/')) {
    showToast('Please select a valid image file', 'error');
    e.target.value = '';
    return;
  }

  // Show preview
  const reader = new FileReader();
  reader.onload = function (event) {
    const img = document.createElement('img');
    img.src = event.target.result;
    img.alt = 'Cover preview';
    modalElements.coverPreview.replaceChildren(img);
  };
  reader.readAsDataURL(file);
}

async function handleManualSubmit(e) {
  e.preventDefault();
  const context = captureAlbumAddContext();

  const formData = new FormData(modalElements.form);

  // Validate required fields
  const artist = formData.get('artist').trim();
  const albumTitle = formData.get('album').trim();

  if (!artist || !albumTitle) {
    showToast('Artist and Album title are required', 'error');
    return;
  }

  // Create album object
  const album = {
    artist: artist,
    album: albumTitle,
    album_id: 'manual-' + globalThis.crypto.randomUUID(), // Generate a unique ID for manual entries
    release_date: formData.get('release_date') || '',
    country: formData.get('country') || '',
    genre_1: '',
    genre_2: '',
    comments: '',
  };

  // Handle cover art if uploaded
  const coverArtFile = formData.get('cover_art');
  if (coverArtFile && coverArtFile.size > 0) {
    showToast('Processing cover art...', 'info');

    try {
      // Resize image to 512x512 using Canvas API
      const img = new Image();
      const reader = new FileReader();

      reader.onload = function (e) {
        img.onload = async function () {
          // Create canvas for resizing
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');

          // Calculate dimensions to maintain aspect ratio (fit inside 512x512)
          let width = img.width;
          let height = img.height;
          const maxSize = 512;

          if (width > height) {
            if (width > maxSize) {
              height = (height * maxSize) / width;
              width = maxSize;
            }
          } else {
            if (height > maxSize) {
              width = (width * maxSize) / height;
              height = maxSize;
            }
          }

          canvas.width = width;
          canvas.height = height;

          // Draw resized image
          ctx.drawImage(img, 0, 0, width, height);

          // Convert to base64 JPEG (quality 0.85)
          const resizedDataUrl = canvas.toDataURL('image/jpeg', 0.85);
          album.cover_image = resizedDataUrl.split(',')[1];
          album.cover_image_format = 'JPEG';

          // Add to list
          await finishManualAdd(album, context);
        };

        img.onerror = function () {
          showToast('Error processing cover art', 'error');
        };

        img.src = e.target.result;
      };

      reader.onerror = function () {
        showToast('Error reading cover art file', 'error');
      };

      reader.readAsDataURL(coverArtFile);
    } catch (_error) {
      showToast('Error processing cover art', 'error');
    }
  } else {
    // No cover art, add directly
    await finishManualAdd(album, context);
  }
}

function finishManualAdd(album, context = captureAlbumAddContext()) {
  return persistAlbumAddition(album, { ...context, manual: true });
}

function closeAddAlbumModal() {
  // The controller's onClose aborts the in-flight search and resets state.
  if (addAlbumController) {
    addAlbumController.close();
  }
}

function resetModalState() {
  albumModalSession++;
  clearSearchResults();

  // Don't reset search mode here - it should maintain its current state
  // Only reset to artist when opening the modal fresh

  syncSearchModeUI();
  setManualView(false);
  modalElements.form?.reset();
  resetCoverPreview();

  currentArtist = null;
}

function showLoading() {
  modalElements.artistResults.classList.add('hidden');
  modalElements.albumResults.classList.add('hidden');
  modalElements.searchEmpty.classList.add('hidden');
  modalElements.searchLoading.classList.remove('hidden');
}

function showArtistResults() {
  modalElements.searchLoading.classList.add('hidden');
  modalElements.searchEmpty.classList.add('hidden');
  modalElements.albumResults.classList.add('hidden');
  modalElements.artistResults.classList.remove('hidden');
}

function showAlbumResults() {
  modalElements.searchLoading.classList.add('hidden');
  modalElements.searchEmpty.classList.add('hidden');
  modalElements.artistResults.classList.add('hidden');
  modalElements.albumResults.classList.remove('hidden');
}

// Display artist results with lazy-loaded images
async function displayArtistResults(artists) {
  currentArtistResults = artists;
  // Abort any previous artist image searches
  if (artistImageAbortController) {
    artistImageAbortController.abort();
  }
  artistImageAbortController = new AbortController();
  const imageSignal = artistImageAbortController.signal;

  resetArtistImageObserver();

  modalElements.artistList.innerHTML = '';
  setTrail({ label: countLabel(artists.length, 'artist') });

  // Reveal the list before observing so the IntersectionObserver can fire for
  // rows that are visible immediately (it won't fire reliably on a later
  // display:none -> visible transition). The rows below are built synchronously,
  // so there is no empty-list flash before paint.
  showArtistResults();

  // Render artists immediately with placeholders, then lazy-load images
  for (const artist of artists) {
    const displayName = formatArtistDisplayName(artist);
    const artistEl = document.createElement('div');
    artistEl.className = 'add-album-row add-album-artist';
    artistEl.tabIndex = 0;
    artistEl.setAttribute('role', 'button');

    // Build disambiguation/secondary text
    let secondaryText = '';
    if (displayName.secondary) {
      secondaryText = displayName.secondary;
    }

    // Add any additional disambiguation that's not already shown
    if (
      artist.disambiguation &&
      artist.disambiguation !== displayName.secondary &&
      artist.disambiguation !== displayName.primary
    ) {
      secondaryText += secondaryText
        ? ` · ${artist.disambiguation}`
        : artist.disambiguation;
    }

    // Country code as-is (the server resolves it to a name when saved)
    const meta = [artist.type || 'Artist', formatCountryCode(artist.country)]
      .filter(Boolean)
      .join(' · ');

    artistEl.innerHTML = artistRowHTML({
      name: displayName.primary,
      warning: !!displayName.warning,
      secondary: secondaryText,
      meta,
    });

    // Store the original artist data with enhanced display info
    const enhancedArtist = {
      ...artist,
      _displayName: displayName,
    };

    artistEl.onclick = () => {
      if (
        currentArtistResults !== artists ||
        modalElements.artistResults.classList.contains('hidden')
      )
        return;
      return selectArtist(enhancedArtist);
    };
    artistEl.onkeydown = (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      artistEl.onclick();
    };

    modalElements.artistList.appendChild(artistEl);

    // Lazy-load the artist image only once the row nears the viewport.
    const searchName =
      displayName.original && !displayName.warning
        ? displayName.primary
        : artist.name;
    artistImageObserver.observe(artistEl, {
      artistEl,
      displayName,
      searchName,
      artistId: artist.id,
      signal: imageSignal,
    });
  }
}

/**
 * Lazy callback: fetch an artist image via provider racing and swap it in for
 * the placeholder. Mirrors the behaviour previously run eagerly per row.
 *
 * @param {Object} ctx - { artistEl, displayName, searchName, artistId, signal }
 */
async function loadArtistImageInto({
  artistEl,
  displayName,
  searchName,
  artistId,
  signal,
}) {
  const excluded = new Set();
  const imageContainer = artistEl.querySelector('.artist-image-container');
  if (!imageContainer || signal.aborted) return;
  imageContainer.classList.remove('is-loading');
  const placeholder = imageContainer.innerHTML;
  const load = async () => {
    try {
      const imageUrl = await searchArtistImageRacing(
        searchName,
        artistId,
        signal,
        excluded
      );
      if (signal.aborted) return;
      if (imageUrl) {
        const img = document.createElement('img');
        img.alt = displayName.primary;
        img.className = 'add-album-artist-img';
        const cleanup = () => {
          clearTimeout(timer);
          img.onload = null;
          img.onerror = null;
          signal.removeEventListener('abort', cancel);
        };
        const cancel = () => {
          cleanup();
          img.src = '';
        };
        const failed = () => {
          cleanup();
          img.src = '';
          if (signal.aborted) return;
          artistImageLoader.evict(searchName, artistId);
          imageContainer.innerHTML = placeholder;
          excluded.add(imageUrl);
          if (excluded.size < 2) void load();
        };
        img.onload = cleanup;
        img.onerror = failed;
        signal.addEventListener('abort', cancel, { once: true });
        const timer = setTimeout(failed, 3000);
        imageContainer.innerHTML = '';
        imageContainer.appendChild(img);
        img.src = imageUrl;
      } else {
        imageContainer.innerHTML = placeholder;
      }
    } catch (_error) {
      if (!signal.aborted) imageContainer.innerHTML = placeholder;
    }
  };
  await load();
}

async function selectArtist(artist) {
  const request = beginSearchRequest();

  // Use the enhanced artist with display name
  const selectedArtist = artist._displayName
    ? {
        ...artist,
        name: artist._displayName.primary, // Use the Latin name for album displays
        originalName: artist.name, // Keep the original for API calls
      }
    : artist;
  currentArtist = selectedArtist;

  showLoading();
  modalElements.albumList.innerHTML = '';
  setTrail({ back: 'artists', label: selectedArtist.name });

  try {
    const result = await searchArtistAlbums(
      selectedArtist.name,
      selectedArtist.id,
      request.signal
    );
    if (!isSearchRequestCurrent(request)) return;

    if (!result.nextOffset && result.albums.length === 0) {
      showToast('No albums or EPs found for this artist', 'error');
      showAlbumResults();
      modalElements.albumList.innerHTML =
        '<p class="add-album-note">No albums or EPs found.</p>';
      return;
    }

    // Display albums - covers will be fetched via coverArtProviders
    displayAlbumResultsWithProvider(
      result.albums,
      result.name,
      selectedArtist,
      request
    );
    appendDiscographyPageButton(result, selectedArtist, request);
  } catch (error) {
    if (!isSearchRequestCurrent(request) || error.name === 'AbortError') {
      // Album loading cancelled - expected behavior
      return;
    }
    console.warn('Loading albums failed:', error);
    showToast(
      `Could not load albums. ${providerFailureMessage(error)}`,
      'error'
    );
    await displayArtistResults(currentArtistResults);
  }
}

function appendDiscographyPageButton(result, artist, request) {
  if (result.nextOffset === null) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'add-album-more';
  button.textContent = 'Load more releases';
  button.onclick = async () => {
    if (button.disabled || !isSearchRequestCurrent(request)) return;
    button.disabled = true;
    button.textContent = 'Loading…';
    try {
      const page = await searchArtistAlbums(
        artist.name,
        artist.id,
        request.signal,
        result.nextOffset
      );
      if (!isSearchRequestCurrent(request)) return;
      const byId = new Map(
        [...result.albums, ...page.albums].map((album) => [
          album.releaseGroupId,
          album,
        ])
      );
      result.albums = [...byId.values()].sort((a, b) =>
        b.releaseDate.localeCompare(a.releaseDate)
      );
      result.nextOffset = page.nextOffset;
      displayAlbumResultsWithProvider(
        result.albums,
        result.name,
        artist,
        request
      );
      appendDiscographyPageButton(result, artist, request);
    } catch (error) {
      if (!isSearchRequestCurrent(request)) return;
      button.disabled = false;
      button.textContent = 'Retry loading more releases';
      showToast(
        `Could not load more albums. ${providerFailureMessage(error)}`,
        'error'
      );
    }
  };
  modalElements.albumList.appendChild(button);
}

// Country code resolution is now handled server-side during album save.
// For display purposes, we show 2-letter codes directly.
// Special MusicBrainz codes that we can resolve client-side without API calls.
function formatCountryCode(countryCode) {
  if (!countryCode) return '';

  const specialCodes = {
    XW: 'Worldwide',
    XE: 'Europe',
    XU: 'Unknown',
  };

  return specialCodes[countryCode] || countryCode;
}

/**
 * Country code of a release's primary (first credited) artist. A list entry
 * has one country, and the server turns a two-letter code into its name, so a
 * collaboration takes its first artist's country rather than a joined string.
 * Not knowing the country never blocks adding the album.
 */
async function primaryArtistCountry(artistCredits, signal) {
  const id = artistCredits?.[0]?.artist?.id;
  if (!id) return '';
  try {
    const artist = await rateLimitedFetch(
      `artist/${id}?fmt=json`,
      'high',
      signal
    );
    return typeof artist?.country === 'string' ? artist.country : '';
  } catch (error) {
    if (signal?.aborted || error.name === 'AbortError') throw error;
    console.warn('Could not look up the artist country:', error);
    return '';
  }
}

async function searchAlbums(query, signal) {
  // HIGH priority: user-initiated album search
  const data = await rateLimitedFetch(
    albumSearchEndpoint(query),
    'high',
    signal
  );

  if (!Array.isArray(data['release-groups'])) {
    throw new Error('Invalid MusicBrainz album response');
  }
  let releaseGroups = data['release-groups'];

  // Filter and sort similar to getArtistReleaseGroups
  const today = new Date();
  const todayStr = today.toISOString().split('T')[0];

  releaseGroups = releaseGroups.filter((rg) => {
    const primaryType = rg['primary-type'];
    const secondaryTypes = rg['secondary-types'] || [];
    const releaseDate = rg['first-release-date'];

    const isValidType =
      (primaryType === 'Album' || primaryType === 'EP') &&
      secondaryTypes.length === 0;

    if (!releaseDate) return false;

    return isValidType && toComparableDate(releaseDate) <= todayStr;
  });

  // Sort by relevance (MusicBrainz already does this) and then by date
  releaseGroups.sort((a, b) => {
    const dateA = a['first-release-date'] || '0000';
    const dateB = b['first-release-date'] || '0000';
    return dateB.localeCompare(dateA);
  });

  return releaseGroups;
}

// Display an artist's discography. Rows with a known cover show it straight
// away; the rest lazy-load through the cover providers.
function displayAlbumResultsWithProvider(
  albums,
  providerName,
  artist,
  request
) {
  if (!isSearchRequestCurrent(request)) return;
  showAlbumResults();
  modalElements.albumList.innerHTML = '';
  setTrail({
    back: 'artists',
    label: artist.name,
    types: albums.map((album) => album.type),
  });

  // Convert to format compatible with addAlbumToList
  const normalizedAlbums = albums.map((album, index) => ({
    id: album.releaseGroupId || `${providerName}-${index}`,
    title: album.title,
    'first-release-date': album.releaseDate,
    'primary-type': album.type,
    coverArt: album.coverUrl || null,
    _source: album.source,
    _artistName: album.artistName,
  }));

  resetAlbumCoverObserver();
  const membership = currentListMembership();

  normalizedAlbums.forEach((album, index) => {
    const hasCover = !!album.coverArt;
    const albumEl = createAlbumRow(
      {
        title: album.title,
        artist: artist.name,
        year: formatReleaseDate(album['first-release-date']),
        type: album['primary-type'],
        releaseGroupId: album.id,
        index,
        coverUrl: album.coverArt,
        isNew: isNewRelease(album['first-release-date']),
        inList: membership.has({
          id: album.id,
          artist: artist.name,
          title: album.title,
        }),
      },
      async () => {
        if (!isSearchRequestCurrent(request)) return;
        showRowBusy(albumEl);
        currentArtist = artist;
        addAlbumToList(album);
      }
    );

    modalElements.albumList.appendChild(albumEl);

    const renderedImg = albumEl
      .querySelector('.album-cover-container')
      ?.querySelector?.('img');
    if (hasCover && renderedImg) {
      loadAlbumCover(
        renderedImg,
        artist.name,
        album.title,
        album.id,
        album,
        request
      );
    }

    // If no cover from provider, lazy-load via the cover art provider system
    if (!hasCover) {
      const img = albumEl.querySelector('img');
      if (img) {
        albumCoverObserver.observe(img, {
          img,
          artistName: artist.name,
          albumTitle: album.title,
          releaseGroupId: album.id,
          album,
          request,
        });
      }
    }
  });

  console.log(
    `📊 [ALBUMS] Displayed ${albums.length} albums from ${providerName}`
  );
}

async function addAlbumToList(releaseGroup) {
  // Show initial loading message
  showToast('Adding album...', 'info');

  console.debug('Adding album for artist:', currentArtist);
  console.debug('Artist country field:', currentArtist.country);

  // Send country code directly to server - it will resolve to full name during save
  const countryCode = currentArtist.country || '';
  if (countryCode) {
    console.debug('Sending country code to server:', countryCode);
  } else {
    console.warn('No country field found for artist:', currentArtist.name);
  }

  const album = {
    artist: currentArtist.name,
    album: releaseGroup.title,
    album_id: releaseGroup.id,
    release_date: releaseGroup['first-release-date'] || '',
    country: countryCode,
    genre_1: '',
    genre_2: '',
    comments: '',
  };

  console.debug('Album object being saved:', album);

  // Set by the cover loader once this row's cover has loaded.
  const coverArtUrl = releaseGroup.coverArt;

  if (coverArtUrl) {
    album.external_cover_url = coverArtUrl;
  }

  // Do not block the optimistic add on image proxying/resizing. The server-side
  // cover fetch queue resolves and stores covers after the list save.
  return addAlbumToCurrentList(album);
}

async function addAlbumToCurrentList(album) {
  // Check if we're viewing recommendations - route to recommendations flow
  if (isViewingRecommendations()) {
    await addAlbumToRecommendations(album);
    return;
  }

  return persistAlbumAddition(album, captureAlbumAddContext());
}

/**
 * Add an album to the recommendations for the current year
 * @param {Object} album - Album object with artist, album, etc.
 */
async function addAlbumToRecommendations(album) {
  const year = getCurrentRecommendationsYear();
  if (!year) {
    showToast('No recommendations year selected', 'error');
    return;
  }

  // Close the add album modal first
  closeAddAlbumModal();

  // Show reasoning modal
  const reasoning = await showReasoningModal(album, year);
  if (!reasoning) {
    // User cancelled
    return;
  }

  try {
    await apiCall(`/api/recommendations/${year}`, {
      method: 'POST',
      body: JSON.stringify({ album, reasoning }),
    });

    showToast(`Recommended "${album.album}" by ${album.artist}`, 'success');

    // Refresh recommendations display
    if (typeof selectRecommendations === 'function') {
      selectRecommendations(year);
    }
  } catch (error) {
    if (error.status === 409) {
      showToast(error.message || 'This album was already recommended', 'info');
      return;
    }
    if (error.status === 403 && error.locked) {
      showToast('Recommendations are locked for this year', 'error');
      return;
    }
    console.error('Error adding recommendation:', error);
    showToast('Error adding recommendation', 'error');
  }
}

// Self-initialize: works both when loaded eagerly (DOMContentLoaded hasn't fired)
// and when loaded lazily via dynamic import() (DOMContentLoaded already fired).
function selfInit() {
  const isAuthPage = window.location.pathname.match(
    /\/(login|register|forgot)/
  );
  if (!isAuthPage) {
    warmupConnections();
    initializeAddAlbumFeature();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', selfInit);
} else {
  selfInit();
}

// Export for use in other modules
export { searchArtistImageRacing };
