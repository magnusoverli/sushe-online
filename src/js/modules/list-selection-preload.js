import { listCoverSource } from './album-display/cover-source.js';
import { isMobileViewport } from '../utils/viewport.js';
const INITIAL_DESKTOP_COVER_PRELOAD_COUNT = 16;
const INITIAL_MOBILE_COVER_PRELOAD_COUNT = 8;
const INITIAL_COVER_PRELOAD_TIMEOUT_MS = 650;

export function createListSelectionPreloader(deps = {}) {
  const {
    win = typeof window !== 'undefined' ? window : null,
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
  } = deps;
  const createImage =
    deps.createImage ||
    (() => {
      if (typeof win?.Image === 'function') return new win.Image();
      if (typeof globalThis.Image === 'function') return new globalThis.Image();
      return null;
    });

  function getInitialCoverPreloadCount() {
    return isMobileViewport(win)
      ? INITIAL_MOBILE_COVER_PRELOAD_COUNT
      : INITIAL_DESKTOP_COVER_PRELOAD_COUNT;
  }

  function getCoverPreloadUrl(album) {
    if (!album || album.cover_image) return null;
    return listCoverSource(
      album.cover_thumb_url,
      album.cover_image_url,
      win?.devicePixelRatio
    );
  }

  function preloadCoverImage(url) {
    return new Promise((resolve) => {
      const image = createImage();
      if (!image) {
        resolve();
        return;
      }

      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const finishAfterDecode = () => {
        if (typeof image.decode === 'function') {
          image
            .decode()
            .catch(() => {})
            .finally(done);
          return;
        }
        done();
      };

      image.onload = finishAfterDecode;
      image.onerror = done;
      image.src = url;

      if (image.complete && image.naturalWidth !== 0) {
        finishAfterDecode();
      }
    });
  }

  async function preloadInitialCoverImages(albums) {
    if (!Array.isArray(albums) || albums.length === 0) return;

    const urls = [];
    const seen = new Set();
    const initialCount = getInitialCoverPreloadCount();

    for (const album of albums.slice(0, initialCount)) {
      const url = getCoverPreloadUrl(album);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      urls.push(url);
    }

    if (urls.length === 0) return;

    await new Promise((resolve) => {
      let settled = false;
      const timer = setTimeoutFn(() => {
        if (settled) return;
        settled = true;
        resolve();
      }, INITIAL_COVER_PRELOAD_TIMEOUT_MS);
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeoutFn(timer);
        resolve();
      };

      Promise.all(urls.map(preloadCoverImage)).then(finish, finish);
    });
  }

  return {
    preloadInitialCoverImages,
  };
}
