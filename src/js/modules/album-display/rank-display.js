import { renderDesktopPosition } from './desktop-layout.js';
import { renderMobilePositionBadge } from './render-parts.js';

export function labelMainRank(row, rank) {
  if (rank == null) return;
  const element = row.querySelector('[data-position-element]');
  element.title = `Main list #${rank}`;
  element.setAttribute('aria-label', element.title);
}

// Replace just the rank. A remote reorder must leave the current list's
// rows, open editors, focus, scroll position and drag handlers intact.
export function refreshRankDisplay(container, lookup) {
  for (const item of container.querySelectorAll('[data-rank-album]')) {
    const rank = lookup(item.dataset.rankAlbum);
    const row = item.querySelector('.album-card') || item;
    const current = row.querySelector('[data-position-element]');
    if ((current?.textContent.trim() ?? '') === String(rank ?? '')) continue;
    const cell = row.querySelector('.position-cell');
    if (cell) {
      cell.outerHTML = renderDesktopPosition(rank);
    } else {
      current?.remove();
      if (rank != null)
        row.insertAdjacentHTML('afterbegin', renderMobilePositionBadge(rank));
    }
    labelMainRank(row, rank);
  }
}
