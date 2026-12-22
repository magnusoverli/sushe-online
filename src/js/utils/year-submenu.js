import { createSubmenuAim, SUBMENU_GRACE_MS } from './submenu-aim.js';
import { placeSubmenu } from './submenu-position.js';

// A lock check can outlive a hover or even a complete menu session.
export function createYearSubmenu(getLockedYears) {
  let generation = 0;
  let dispose;
  function reset() {
    generation++;
    dispose?.();
    dispose = null;
  }

  async function open({
    parent,
    trigger,
    years,
    lists,
    selector,
    renderYears,
  }) {
    if (!parent || !trigger || !years || !lists || trigger.disabled) return;
    reset();
    const current = generation;
    lists.classList.add('hidden');
    trigger.classList.add('bg-gray-700', 'text-white');
    await getLockedYears();
    if (
      generation !== current ||
      parent.classList.contains('hidden') ||
      !trigger.classList.contains('bg-gray-700') ||
      trigger.disabled
    )
      return;

    const renderLists = renderYears(years);
    if (renderLists)
      dispose = bindYearSubmenu(years, lists, selector, renderLists);
    placeSubmenu(
      years,
      parent.getBoundingClientRect(),
      trigger.getBoundingClientRect().top
    );
    years.classList.remove('hidden');
  }

  return { open, reset };
}

// All years reuse one list panel. Keep its contents stable while the pointer
// crosses another year on the way to a destination.
function bindYearSubmenu(years, lists, selector, renderLists) {
  const aim = createSubmenuAim(years);
  let active;
  let timer;
  const unhighlight = () =>
    active?.classList.remove('bg-gray-700', 'text-white');

  function hide() {
    clearTimeout(timer);
    unhighlight();
    active = null;
    lists.classList.add('hidden');
  }

  function show(button) {
    if (years.classList.contains('hidden')) return;
    unhighlight();
    active = button;
    button.classList.add('bg-gray-700', 'text-white');
    renderLists(button);
    placeSubmenu(
      lists,
      years.getBoundingClientRect(),
      button.getBoundingClientRect().top,
      undefined,
      {
        parentSide: years.dataset.submenuSide,
      }
    );
    lists.classList.remove('hidden');
  }

  function leave(event) {
    aim.cancel();
    if (lists.contains(event.relatedTarget)) return;
    unhighlight();
    clearTimeout(timer);
    timer = setTimeout(hide, SUBMENU_GRACE_MS);
  }

  for (const button of years.querySelectorAll(selector)) {
    button.addEventListener('mouseenter', (event) => {
      clearTimeout(timer);
      aim.enter(event, active && active !== button ? lists : null, () =>
        show(button)
      );
    });
    button.addEventListener('mouseleave', leave);
  }

  lists.onmouseenter = () => {
    aim.cancel();
    clearTimeout(timer);
    active?.classList.add('bg-gray-700', 'text-white');
  };
  lists.onmouseleave = leave;
  return () => {
    aim.destroy();
    hide();
    lists.onmouseenter = lists.onmouseleave = null;
  };
}
