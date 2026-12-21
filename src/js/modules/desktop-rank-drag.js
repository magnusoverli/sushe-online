import { displayPosition } from './album-display/position-badge.js';

// A native drag image cannot change its rank. Translate the original grid row
// instead, keeping the cover and the number in the same composited layer.
const DRAG_THRESHOLD = 5;
const MAX_SCROLL_PER_SECOND = 900;
const MAX_FRAME_MS = 32;

function scrollSpeed(y, bounds, sensitivity) {
  const edge = Math.min(sensitivity, bounds.height / 3);
  const bottom = Math.max(0, y - bounds.bottom + edge);
  const top = Math.max(0, bounds.top + edge - y);
  return (
    MAX_SCROLL_PER_SECOND * Math.max(-1, Math.min(1, (bottom - top) / edge))
  );
}

// Leave the DOM order alone until drop. A neighbour crossing the gap
// either moves by one dragged row height or returns to its original slot.
function createSlots(rows, item, height) {
  const oldIndex = Array.prototype.indexOf.call(rows, item);
  const touched = new Map();
  let index = oldIndex;
  let slot = 0;

  function update(offset) {
    const step = offset > slot ? 1 : -1;
    const changes = [];
    while (index + step >= 0 && index + step < rows.length) {
      const returning = step * (index - oldIndex) < 0;
      const source = returning ? index : index + step;
      const row = rows[source];
      const size = row.getBoundingClientRect().height;
      if (step * (offset - slot) < size / 2) break;
      changes.push({
        row,
        source,
        rank: index + 1,
        shift: returning ? 0 : -step * height,
      });
      slot += step * size;
      index += step;
    }
    if (!changes.length) return;
    for (const { row, source, rank, shift } of changes) {
      touched.set(row, source);
      row.classList.add('album-rank-shifting');
      row.style.translate = `0 ${shift}px`;
      displayPosition(row, rank);
    }
    displayPosition(item, index + 1);
  }

  function finish(container, cancelled) {
    for (const [row, source] of touched) {
      row.classList.remove('album-rank-shifting');
      row.style.removeProperty('translate');
      if (cancelled) displayPosition(row, source + 1);
    }
    if (cancelled) {
      displayPosition(item, oldIndex + 1);
      return oldIndex;
    }
    if (index !== oldIndex) {
      const target = rows[index];
      container.insertBefore(
        item,
        index > oldIndex ? target.nextSibling : target
      );
    }
    return index;
  }
  return { update, finish, oldIndex };
}

function createRowMotion(container, item, start, options) {
  const { scroll } = options;
  const origin = item.getBoundingClientRect();
  const initialScroll = scroll.scrollTop;
  const min =
    container.firstElementChild.getBoundingClientRect().top - origin.top;
  const max =
    container.lastElementChild.getBoundingClientRect().bottom - origin.bottom;
  const slots = createSlots(container.children, item, origin.height);
  const { oldIndex } = slots;
  item.classList.add('album-rank-dragging');
  options.onStart({ item, oldIndex });

  function move(y) {
    const delta = y - start.clientY + scroll.scrollTop - initialScroll;
    const offset = Math.min(max, Math.max(min, delta));
    slots.update(offset);
    item.style.transform = `translate3d(0, ${offset}px, 0)`;
  }

  function finish(cancelled) {
    const newIndex = slots.finish(container, cancelled);
    item.style.removeProperty('transform');
    item.classList.remove('album-rank-dragging');
    options.onEnd({ item, oldIndex, newIndex, to: container });
  }
  return { move, finish };
}

function createFrameLoop(options, getY, motion, config) {
  let frame;
  let lastTime;

  function schedule() {
    if (frame == null) frame = requestAnimationFrame(paint);
  }

  function paint(time) {
    frame = null;
    const y = getY();
    const { scroll, scrollSensitivity } = options;
    const speed = scrollSpeed(
      y,
      scroll.getBoundingClientRect(),
      scrollSensitivity
    );
    const elapsed =
      lastTime == null ? 0 : Math.min(time - lastTime, MAX_FRAME_MS);
    lastTime = time;
    const before = scroll.scrollTop;
    if (speed) scroll.scrollTop += (speed * elapsed) / 1000;
    if (speed && (!elapsed || scroll.scrollTop !== before)) schedule();
    motion.move(y);
  }

  options.scroll.addEventListener('scroll', schedule, config);
  return {
    schedule,
    cancel() {
      if (frame != null) cancelAnimationFrame(frame);
    },
  };
}

function trackPointer(container, item, start, options, release) {
  const { pointerId } = start;
  const events = new AbortController();
  const config = { signal: events.signal };
  let motion;
  let y = start.clientY;
  let animation;

  function move(event) {
    if (event.pointerId !== pointerId) return;
    y = event.clientY;
    if (!motion) {
      if (Math.abs(y - start.clientY) < DRAG_THRESHOLD) return;
      container.setPointerCapture(pointerId);
      motion = createRowMotion(container, item, start, options);
      animation = createFrameLoop(options, () => y, motion, config);
    }
    animation.schedule();
  }

  function end(event) {
    if (event?.pointerId != null && event.pointerId !== pointerId) return;
    events.abort();
    animation?.cancel();
    release();
    if (!motion) return;
    if (container.hasPointerCapture(pointerId))
      container.releasePointerCapture(pointerId);
    const dropped =
      event?.type === 'pointerup' && item.parentElement === container;
    if (dropped) motion.move(event.clientY);
    motion.finish(!dropped);
  }

  window.addEventListener('pointermove', move, config);
  window.addEventListener('pointerup', end, config);
  window.addEventListener('pointercancel', end, config);
  window.addEventListener('blur', end, config);
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') end();
    },
    config
  );
  container.addEventListener('lostpointercapture', end, config);
  window.addEventListener('resize', end, config);
  item.addEventListener('dragstart', (event) => event.preventDefault(), config);
  return end;
}

// Leave touch gestures to Sortable, including touch on wide screens.
export function bindDesktopRankDrag(container, options, isCurrent) {
  const filter = options.filter;
  let cancel;
  function down(event) {
    if (
      event.pointerType === 'touch' ||
      event.button !== 0 ||
      !event.isPrimary ||
      cancel
    )
      return;
    const item = event.target.closest('.album-row');
    if (
      item?.parentElement !== container ||
      event.target.closest(filter) ||
      event.target.isContentEditable ||
      !isCurrent()
    )
      return;
    cancel = trackPointer(container, item, event, options, () => {
      cancel = null;
    });
  }
  container.addEventListener('pointerdown', down);
  options.filter = (event) => Boolean(cancel || event.target.closest(filter));
  return () => {
    container.removeEventListener('pointerdown', down);
    cancel?.();
  };
}
