import { createSubmenuAim, SUBMENU_GRACE_MS } from './submenu-aim.js';
import { setupSubmenuHover, setupChainedSubmenus } from './submenu-behavior.js';

/**
 * Create a shared controller for context-menu submenus.
 *
 * The controller coordinates:
 * - top-level trigger hover/click behavior
 * - mutual exclusion between submenu branches
 * - chained mouse-leave behavior across context menu + submenus
 * - cleanup of event listeners/timeouts on re-initialization
 *
 * @param {Object} config
 * @param {string|HTMLElement} config.contextMenuId - Context menu element/id
 * @param {Array<Object>} config.branches - Submenu branch definitions
 * @param {number} [config.hideDelay=100] - Hide delay in ms
 * @param {boolean} [config.showOnClick=true] - Whether trigger click also opens submenu
 * @param {Function} [config.onHideAll] - Called after all branches are hidden
 * @param {Object} [deps] - Optional test overrides
 * @param {Function} [deps.setupSubmenuHoverFn] - Override setupSubmenuHover
 * @param {Function} [deps.setupChainedSubmenusFn] - Override setupChainedSubmenus
 * @returns {{ initialize: Function, hideAll: Function, destroy: Function }}
 */
export function createContextSubmenuController(config, deps = {}) {
  const {
    contextMenuId,
    branches = [],
    hideDelay = SUBMENU_GRACE_MS,
    showOnClick = true,
    onHideAll,
  } = config;

  const setupSubmenuHoverFn = deps.setupSubmenuHoverFn || setupSubmenuHover;
  const setupChainedSubmenusFn =
    deps.setupChainedSubmenusFn || setupChainedSubmenus;

  const hoverHandles = new Map();
  let activeBranch;
  let aim;
  let chainedHandle = null;

  const resolveElement = (elementOrId) => {
    if (!elementOrId) return null;
    if (typeof elementOrId === 'string') {
      return document.getElementById(elementOrId);
    }
    return elementOrId;
  };

  const resolveElements = (items = []) =>
    items.map((item) => resolveElement(item)).filter(Boolean);

  const firstPanel = (branch) => resolveElement(branch?.submenuIds?.[0]);

  const hideBranch = (branch) => {
    if (!branch) return;

    if (activeBranch === branch) activeBranch = null;
    hoverHandles.get(branch)?.clearHideTimeout();
    if (branch.onHide) branch.onHide();
    else firstPanel(branch)?.classList.add('hidden');

    const triggerEl = resolveElement(branch.triggerId);
    triggerEl?.classList.remove('bg-gray-700', 'text-white');
  };

  const hideOtherBranches = (activeBranch) => {
    branches.forEach((branch) => {
      if (branch !== activeBranch) {
        hideBranch(branch);
      }
    });
  };

  const hideAllBranches = () => {
    aim?.cancel();
    branches.forEach((branch) => hideBranch(branch));
    onHideAll?.();
  };

  const buildChainedSubmenuConfig = () => {
    const submenus = [];

    branches.forEach((branch) => {
      const triggerEl = resolveElement(branch.triggerId);
      const relatedMenus = resolveElements(branch.relatedMenuIds || []);

      (branch.submenuIds || []).forEach((submenuId) => {
        const submenuEl = resolveElement(submenuId);
        submenus.push({
          element: submenuEl,
          triggerElement: triggerEl,
          relatedMenus,
          onEnter() {
            if (activeBranch !== branch) return;
            aim.cancel();
            hoverHandles.get(branch)?.clearHideTimeout();
            triggerEl.classList.add('bg-gray-700', 'text-white');
          },
          onReturn() {
            if (activeBranch === branch) hideBranch(branch);
          },
        });
      });
    });

    return submenus;
  };

  const destroy = () => {
    hoverHandles.forEach((handle) => {
      handle?.clearHideTimeout?.();
      handle?.destroy?.();
    });
    hoverHandles.clear();
    aim?.destroy();
    activeBranch = null;

    chainedHandle?.destroy?.();
    chainedHandle = null;
  };

  const initialize = () => {
    destroy();

    const contextMenuEl = resolveElement(contextMenuId);
    if (!contextMenuEl) return;
    aim = createSubmenuAim(contextMenuEl, hideDelay);

    branches.forEach((branch) => {
      const triggerEl = resolveElement(branch.triggerId);
      if (!triggerEl) return;

      const handle = setupSubmenuHoverFn(triggerEl, {
        onShow: (event) => {
          const panel =
            activeBranch === branch ? null : firstPanel(activeBranch);
          aim.enter(event, panel, () => {
            if (contextMenuEl.classList.contains('hidden')) return;
            hideOtherBranches(branch);
            activeBranch = branch;
            branch.onShow?.();
          });
        },
        onLeave: aim.cancel,
        shouldDelayHide: (event) =>
          !contextMenuEl.contains(event.relatedTarget) ||
          aim.towards(event, firstPanel(branch)),
        relatedElements: () =>
          resolveElements([
            ...(branch.submenuIds || []),
            ...(branch.relatedMenuIds || []),
          ]),
        onHide: () => {
          if (activeBranch === branch) hideBranch(branch);
        },
        hideDelay,
        showOnClick:
          typeof branch.showOnClick === 'boolean'
            ? branch.showOnClick
            : showOnClick,
      });

      hoverHandles.set(branch, handle);
    });

    chainedHandle = setupChainedSubmenusFn({
      contextMenu: contextMenuEl,
      submenus: buildChainedSubmenuConfig(),
      hideDelay,
      onHideAll: hideAllBranches,
    });
  };

  return {
    initialize,
    hideAll: hideAllBranches,
    destroy,
  };
}
