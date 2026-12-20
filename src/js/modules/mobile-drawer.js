/**
 * Mobile list drawer (#mobileMenu): open/close toggle and swipe-to-close.
 *
 * Opening locks background scroll, hides the add-album FAB and collapses
 * sidebar groups down to the active list.
 */

import { onViewportChange } from '../utils/viewport.js';
import { createFocusManager, enterDialog } from './modal-a11y.js';

const CLOSE_THRESHOLD_PX = 80; // swipe distance needed to close
const HIDE_AFTER_CLOSE_MS = 200; // matches --sidebar-transition-duration

export function createMobileDrawer(deps = {}) {
  const doc = deps.doc || globalThis.document;
  const {
    collapseGroupsForActiveList = () => {},
    isSidebarDragActive = () => false,
    setTimeoutFn = globalThis.setTimeout,
  } = deps;

  const preventBackdropScroll = (e) => e.preventDefault();

  let releaseDrawer;

  function trapDrawerKeys(drawer) {
    const focus = createFocusManager(drawer, { doc });
    const layer = enterDialog(drawer, focus);
    function handleKey(event) {
      if (!layer.isTop() || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        toggle();
      } else focus.handleTab(event);
    }
    doc.addEventListener('keydown', handleKey);
    const unsubscribe = onViewportChange((mobile) => {
      if (!mobile) close(elements());
    });
    return () => {
      unsubscribe();
      doc.removeEventListener('keydown', handleKey);
      layer.leave();
    };
  }

  function elements() {
    return {
      menu: doc.getElementById('mobileMenu'),
      backdrop: doc.getElementById('mobileMenuBackdrop'),
      drawer: doc.getElementById('mobileMenuDrawer'),
      fab: doc.getElementById('addAlbumFAB'),
      albumContainer: doc.getElementById('albumContainer'),
    };
  }

  function close({ menu, backdrop, drawer, fab, albumContainer }) {
    menu.dataset.open = 'false';
    backdrop.style.opacity = '0';
    drawer.style.transform = 'translateX(-100%)';
    releaseDrawer?.();
    releaseDrawer = null;
    menu.inert = true;
    if (albumContainer) {
      albumContainer.style.overflow = '';
      albumContainer.style.touchAction = '';
    }
    backdrop.removeEventListener('touchmove', preventBackdropScroll);
    if (fab) {
      fab.style.opacity = '';
      fab.style.pointerEvents = 'auto';
    }
    setTimeoutFn(() => {
      if (menu.dataset.open === 'false') {
        menu.style.visibility = 'hidden';
        menu.classList.add('pointer-events-none');
      }
    }, HIDE_AFTER_CLOSE_MS);
  }

  function open({ menu, backdrop, drawer, fab, albumContainer }) {
    menu.dataset.open = 'true';
    menu.style.visibility = 'visible';
    menu.classList.remove('pointer-events-none');
    menu.inert = false;
    if (albumContainer) {
      albumContainer.style.overflow = 'hidden';
      albumContainer.style.touchAction = 'none';
    }
    backdrop.addEventListener('touchmove', preventBackdropScroll, {
      passive: false,
    });
    collapseGroupsForActiveList();
    releaseDrawer = trapDrawerKeys(drawer);
    void drawer.offsetWidth; // flush styles so the slide-in transitions
    backdrop.style.opacity = '1';
    drawer.style.transform = 'translateX(0)';
    if (fab) {
      fab.style.opacity = '0';
      fab.style.pointerEvents = 'none';
    }
  }

  function toggle() {
    const els = elements();
    if (!els.menu || !els.backdrop || !els.drawer) return;
    if (els.menu.dataset.open === 'true') {
      close(els);
    } else {
      open(els);
    }
  }

  /** Swipe left on the open drawer to close it. */
  function initializeSwipeToClose() {
    const { menu, backdrop, drawer } = elements();
    if (!drawer) return;

    let startX = 0;
    let currentX = 0;
    let isDragging = false;

    drawer.addEventListener(
      'touchstart',
      (e) => {
        if (menu.dataset.open !== 'true') return;
        if (isSidebarDragActive()) return;
        startX = e.touches[0].clientX;
        currentX = startX;
        isDragging = true;
        drawer.style.transitionDuration = '0ms';
        if (backdrop) backdrop.style.transitionDuration = '0ms';
      },
      { passive: true }
    );

    drawer.addEventListener(
      'touchmove',
      (e) => {
        if (!isDragging) return;
        currentX = e.touches[0].clientX;
        const deltaX = currentX - startX;
        if (deltaX < 0) {
          drawer.style.transform = 'translateX(' + deltaX + 'px)';
          const progress = Math.min(Math.abs(deltaX) / drawer.offsetWidth, 1);
          if (backdrop) backdrop.style.opacity = String(1 - progress);
        }
      },
      { passive: true }
    );

    drawer.addEventListener(
      'touchend',
      () => {
        if (!isDragging) return;
        isDragging = false;
        const deltaX = currentX - startX;
        drawer.style.transitionDuration = '';
        if (backdrop) backdrop.style.transitionDuration = '';

        if (deltaX < -CLOSE_THRESHOLD_PX) {
          toggle();
        } else {
          drawer.style.transform = 'translateX(0)';
          if (backdrop) backdrop.style.opacity = '1';
        }
      },
      { passive: true }
    );
  }

  return { toggle, initializeSwipeToClose };
}
