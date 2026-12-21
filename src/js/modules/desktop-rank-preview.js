import { displayPosition } from './album-display/position-badge.js';

// Keep native hit testing and scrolling. The browser freezes its drag image,
// so use a transparent image and move one live row above the list instead.
export function setRankDragImage(transfer, row) {
  transfer.setData('Text', row.textContent);
  const image = row.ownerDocument.createElement('canvas');
  image.width = 1;
  image.height = 1;
  transfer.setDragImage(image, 0, 0);
}

export function createDesktopRankPreview(row, start) {
  const doc = row.ownerDocument;
  const rect = row.getBoundingClientRect();
  const preview = row.cloneNode(true);
  preview.classList.remove(
    'sortable-ghost',
    'sortable-chosen',
    'album-row--selected'
  );
  preview.classList.add('album-rank-preview');
  preview.setAttribute('aria-hidden', 'true');
  preview.inert = true;
  preview.style.width = `${rect.width}px`;
  preview.style.height = `${rect.height}px`;
  preview.style.left = `${rect.left}px`;
  preview.style.top = `${rect.top}px`;
  doc.body.appendChild(preview);

  let frame;
  const { clientX, clientY } = start;
  let x;
  let y;
  function paint() {
    frame = null;
    preview.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }
  function move(event) {
    x = event.clientX - clientX;
    y = event.clientY - clientY;
    if (frame == null) frame = requestAnimationFrame(paint);
  }
  // Sortable stops propagation inside the list.
  doc.addEventListener('dragover', move, true);

  return {
    update(rank) {
      displayPosition(preview, rank);
    },
    remove() {
      doc.removeEventListener('dragover', move, true);
      if (frame != null) cancelAnimationFrame(frame);
      preview.remove();
    },
  };
}
