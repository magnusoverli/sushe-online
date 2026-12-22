import { formatTime } from '../utils/time-utils.js';

// One set of controls for both transports. Drop all listeners on source changes.
export function bindMiniplayer(elements, controls) {
  const controller = new AbortController();
  const on = (target, event, handler) =>
    target?.addEventListener(event, handler, { signal: controller.signal });
  on(elements.playPauseBtn, 'click', controls.toggle);
  on(elements.nextBtn, 'click', controls.next);
  on(elements.prevBtn, 'click', controls.previous);
  on(elements.muteBtn, 'click', controls.mute);
  on(elements.volumeSlider, 'input', (e) =>
    controls.volume(e.target.valueAsNumber)
  );
  on(elements.volumeSlider, 'pointerdown', () => controls.adjusting?.(true));
  const fraction = () =>
    elements.progress.valueAsNumber / Number(elements.progress.max);
  on(elements.progress, 'input', () => {
    controls.seeking(true);
    elements.timeElapsed.textContent = formatTime(
      fraction() * controls.duration()
    );
    elements.progress.style.setProperty('--progress', fraction() * 100 + '%');
  });
  on(elements.progress, 'change', () => {
    controls.seek(Math.floor(fraction() * controls.duration()));
    controls.seeking(false);
  });
  for (const event of ['pointerup', 'pointercancel']) {
    on(document, event, () => controls.adjusting?.(false));
    on(elements.progress, event, () => controls.seeking(false));
  }
  if (controls.close) on(elements.closeBtn, 'click', controls.close);
  if (controls.device) {
    on(elements.deviceBtn, 'click', (e) => {
      e.stopPropagation();
      controls.device();
    });
    on(document, 'click', (e) => {
      if (!elements.deviceDropdown?.contains(e.target)) controls.dismiss();
    });
  }
  on(document, 'keydown', (e) => handleShortcut(e, controls));
  return () => controller.abort();
}

function handleShortcut(e, controls) {
  if (
    !controls.active() ||
    document.activeElement?.matches('input,textarea') ||
    document.activeElement?.isContentEditable
  )
    return;
  if (e.code === 'Space' && e.target === document.body) {
    e.preventDefault();
    controls.toggle();
  }
  if (!e.shiftKey || !['ArrowLeft', 'ArrowRight'].includes(e.code)) return;
  e.preventDefault();
  if (e.code === 'ArrowLeft') controls.previous();
  else controls.next();
}
