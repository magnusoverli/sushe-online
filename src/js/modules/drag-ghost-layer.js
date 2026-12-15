/**
 * Drag ghost layer
 *
 * SortableJS appends its touch-drag ghost inside the list, which sits in the
 * scrolling #albumContainer. While autoscroll runs, that ghost stretches the
 * scroll area (so scrolling never reaches an end) and, on iOS where the ghost
 * is positioned absolutely, drifts away from the finger. Sortable is told to
 * put the ghost on <body> instead (fallbackOnBody), and this module moves it
 * into a fixed, full-screen layer that carries the list's classes, so every
 * style written for cards inside the list still applies to the ghost.
 *
 * @module drag-ghost-layer
 */

export const GHOST_LAYER_CLASS = 'sortable-ghost-layer';

/**
 * @param {Object} [deps]
 * @param {Document} [deps.doc] - Document to build the layer in
 * @returns {{ lift: Function, drop: Function }}
 */
export function createDragGhostLayer(deps = {}) {
  const doc = deps.doc || document;
  let layer = null;

  /**
   * Move the drag ghost into a fixed layer outside the scroller.
   * @param {HTMLElement|null} ghost - Sortable's ghost element
   * @param {HTMLElement} source - The sortable list the ghost was cloned from
   */
  function lift(ghost, source) {
    drop();
    if (!ghost || !source) return;
    layer = doc.createElement('div');
    layer.className = `${source.className} ${GHOST_LAYER_CLASS}`;
    layer.setAttribute('aria-hidden', 'true');
    layer.appendChild(ghost);
    doc.body.appendChild(layer);
  }

  /** Remove the layer (and any ghost still in it). */
  function drop() {
    if (layer) layer.remove();
    layer = null;
  }

  return { lift, drop };
}
