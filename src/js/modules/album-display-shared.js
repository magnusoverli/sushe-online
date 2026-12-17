/**
 * Shared helpers and caches for album display rendering.
 */
import { createCoverQueue } from './album-display/cover-queue.js';

export const PLACEHOLDER_GIF =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export function attachMobileCoverPlayback(card, onPlay) {
  const cover = card?.querySelector?.('.mobile-album-cover');
  if (!cover || typeof onPlay !== 'function') return false;

  cover.style.cursor = 'pointer';
  cover.setAttribute?.('role', 'button');
  cover.setAttribute?.('tabindex', '0');

  const stopPropagation = (event) => event.stopPropagation();
  cover.addEventListener('touchstart', stopPropagation, { passive: true });
  cover.addEventListener('touchend', stopPropagation, { passive: true });
  cover.addEventListener('click', (event) => {
    event.stopPropagation();
    event.preventDefault();
    onPlay();
  });
  cover.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.stopPropagation();
    event.preventDefault();
    onPlay();
  });

  return true;
}

const COVER_RETRY_DELAY_MS = 2500;
const MAX_COVER_RETRIES = 2;

function addRetryParam(url) {
  try {
    const origin = globalThis.location?.origin || 'http://localhost';
    const parsed = new URL(url, origin);
    parsed.searchParams.set('coverRetry', String(Date.now()));
    return parsed.pathname + parsed.search + parsed.hash;
  } catch (_error) {
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}coverRetry=${Date.now()}`;
  }
}

// JSON escapes embedded newlines, so the first newline always separates
// identity from mutable fields, including free text containing pipes.
export function fingerprintIdentity(fingerprint) {
  return fingerprint.slice(0, fingerprint.indexOf('\n'));
}

export function albumMutableFingerprint(album) {
  const identity = JSON.stringify(
    album._id || album.album_id
      ? [album._id, album.album_id]
      : [album.artist, album.album, album.release_date]
  );
  const fields = JSON.stringify([
    album.artist,
    album.album,
    album.release_date,
    album.country,
    album.genre_1,
    album.genre_2,
    album.comments,
    album.comments_2,
    album.primary_track,
    album.secondary_track,
    Array.isArray(album.availability) ? [...album.availability].sort() : [],
    album.availability_links,
    album.taxonomy,
    album.cover_thumb_url,
    album.cover_image_url,
    album.cover_thumbnail_updated_at,
    album.cover_image_updated_at,
    album.cover_image_format,
    album.summary,
    album.summary_source || album.summarySource,
    album.recommended_by,
    album.recommended_at,
    album.is_disqualified,
    album.disqualification_reason,
    album.tracks,
  ]);
  // Keep potentially large base64 data out of JSON serialization.
  return `${identity}\n${fields}${album.cover_image || ''}`;
}

function renderCoverPlaceholder(parent) {
  parent.innerHTML = `<div class="album-cover-placeholder rounded-sm bg-gray-800 shadow-lg">
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="text-ornament">
      <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
      <circle cx="8.5" cy="8.5" r="1.5"></circle>
      <polyline points="21 15 16 10 5 21"></polyline>
    </svg>
  </div>`;
}

export function createAlbumDisplayShared(deps = {}) {
  const doc = deps.doc || (typeof document !== 'undefined' ? document : null);
  const setTimer = deps.setTimeout || globalThis.setTimeout;

  const {
    computeGridTemplate,
    getVisibleColumns,
    getToggleableColumns,
    isColumnVisible,
  } = deps;

  let rowElementsCache = new WeakMap();
  const coverQueue = createCoverQueue();

  function cacheAvailabilityHtml(root) {
    return root.querySelector('.album-availability')?.outerHTML || '';
  }

  function handleCoverError(image) {
    const coverSrc = image.dataset.coverSrc || image.src;
    const retryCount = Number.parseInt(
      image.dataset.coverRetryCount || '0',
      10
    );

    if (coverSrc && retryCount < MAX_COVER_RETRIES) {
      image.dataset.coverRetryCount = String(retryCount + 1);
      image.src = PLACEHOLDER_GIF;
      setTimer(() => {
        if (image.isConnected === false) return;
        if (image.dataset.coverSrc !== coverSrc) return;
        image.src = addRetryParam(coverSrc);
      }, COVER_RETRY_DELAY_MS);
      return;
    }

    if (image.parentElement) {
      renderCoverPlaceholder(image.parentElement);
    }
  }

  function attachCoverErrorRetry(image) {
    if (image.dataset.coverRetryAttached === 'true') return;
    if (typeof image.addEventListener !== 'function') return;

    image.dataset.coverRetryAttached = 'true';
    image.addEventListener('error', () => handleCoverError(image));
  }

  function applyVisibilityInPlace() {
    const container = doc?.getElementById('albumContainer');
    if (!container) return;

    const newTemplate = computeGridTemplate(getVisibleColumns());
    const header = container.querySelector('.album-header');
    if (header) {
      header.style.gridTemplateColumns = newTemplate;
    }

    container.querySelectorAll('.album-row').forEach((row) => {
      row.style.gridTemplateColumns = newTemplate;
    });

    for (const column of getToggleableColumns()) {
      const visible = isColumnVisible(column.id);
      container
        .querySelectorAll(`.${column.cellClass}`)
        .forEach((cell) => cell.classList.toggle('column-hidden', !visible));
    }
  }

  // Attach retries before swapping in real URLs. Visible covers already have
  // their high-priority src; only the off-screen ones use the shared queue.
  function loadCoverImages(container) {
    container
      .querySelectorAll('img[data-cover-src]')
      .forEach(attachCoverErrorRetry);
    container
      .querySelectorAll('img[data-lazy-src]')
      .forEach(coverQueue.enqueue);
  }

  function updateCoverInPlace(media, { src, fullSrc, alt }) {
    if (!media) return null;
    let image = media.querySelector?.('img') || null;

    if (!src) {
      renderCoverPlaceholder(media);
      return null;
    }

    if (!image) {
      image = doc?.createElement?.('img');
      if (!image) return null;
      image.className = media.dataset.coverImageClass || '';
      image.loading = 'lazy';
      image.decoding = 'async';
      media.replaceChildren(image);
    }

    const previousSrc = image.dataset.coverSrc;
    image.dataset.coverSrc = src;
    image.dataset.fullSrc = fullSrc || src;
    image.alt = alt || '';
    attachCoverErrorRetry(image);
    if (previousSrc !== src) {
      delete image.dataset.coverRetryCount;
      if (image.dataset.lazySrc) image.dataset.lazySrc = src;
      else image.src = src;
    }
    return image;
  }

  function cacheDesktopRowElements(row) {
    const cache = {
      albumName: row.querySelector('.album-name'),
      releaseDate: row.querySelector('.release-date-display'),
      availabilityBadges: row.querySelector('.album-availability'),
      taxonomySlot: row.querySelector('[data-taxonomy-slot]'),
      artist: row.querySelector('.artist-cell span'),
      countryCell: row.querySelector('.country-cell'),
      genre1Cell: row.querySelector('.genre-1-cell'),
      genre2Cell: row.querySelector('.genre-2-cell'),
      commentCell: row.querySelector('.comment-cell'),
      comment2Cell: row.querySelector('.comment-2-cell'),
      trackCell: row.querySelector('.track-cell'),
      coverMedia: row.querySelector('[data-cover-media]'),
      badgeContainer: row.querySelector('[data-desktop-album-badges]'),
      disqualificationSlot: row.querySelector('[data-disqualification-slot]'),
      availabilityHtml: cacheAvailabilityHtml(row),
    };

    if (cache.countryCell) {
      cache.countrySpan = cache.countryCell.querySelector('span');
    }
    if (cache.genre1Cell) {
      cache.genre1Span = cache.genre1Cell.querySelector('span');
    }
    if (cache.genre2Cell) {
      cache.genre2Span = cache.genre2Cell.querySelector('span');
    }
    if (cache.commentCell) {
      cache.commentSpan = cache.commentCell.querySelector('span');
    }
    if (cache.comment2Cell) {
      cache.comment2Span = cache.comment2Cell.querySelector('span');
    }

    rowElementsCache.set(row, cache);
    return cache;
  }

  function cacheMobileCardElements(card) {
    const cache = {
      titleRow: card.querySelector('[data-mobile-title-row]'),
      albumTitle: card.querySelector('[data-field="album-mobile-title"]'),
      releaseDate: card.querySelector('.release-date-display'),
      availabilityBadges: card.querySelector('.album-availability'),
      artistText: card.querySelector('[data-field="artist-mobile-text"]'),
      countryText: card.querySelector('[data-field="country-mobile-text"]'),
      genreText: card.querySelector('[data-field="genre-mobile-text"]'),
      trackText: card.querySelector('[data-field="track-mobile-text"]'),
      secondaryTrackText: card.querySelector(
        '[data-field="secondary-track-mobile-text"]'
      ),
      coverMedia: card.querySelector('[data-cover-media]'),
      badgeContainer: card.querySelector('[data-mobile-album-badges]'),
      disqualificationSlot: card.querySelector('[data-disqualification-slot]'),
      availabilityHtml: cacheAvailabilityHtml(card),
    };

    rowElementsCache.set(card, cache);
    return cache;
  }

  function getCachedElements(row, isMobile) {
    let cache = rowElementsCache.get(row);
    if (
      !cache ||
      Object.values(cache).some(
        (element) => element?.nodeType && !row.contains(element)
      )
    ) {
      cache = isMobile
        ? cacheMobileCardElements(row)
        : cacheDesktopRowElements(row);
    }
    return cache;
  }

  function resetRowElementsCache() {
    rowElementsCache = new WeakMap();
  }

  function generateAlbumFingerprint(albums) {
    if (!albums || albums.length === 0) return '';

    const fingerprint = albums
      .map((album) => albumMutableFingerprint(album))
      .join('::');
    return fingerprint;
  }

  function invalidateFingerprint() {}

  function extractMutableFingerprints(albums) {
    if (!albums || albums.length === 0) return null;

    return albums.map((album) => albumMutableFingerprint(album));
  }

  function resetFingerprintCache() {}

  return {
    applyVisibilityInPlace,
    loadCoverImages,
    resetCoverQueue: coverQueue.reset,
    updateCoverInPlace,
    getCachedElements,
    resetRowElementsCache,
    generateAlbumFingerprint,
    invalidateFingerprint,
    extractMutableFingerprints,
    resetFingerprintCache,
  };
}
