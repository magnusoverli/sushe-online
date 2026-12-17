import {
  buildListMenuConfig,
  configureListMenuLocks,
} from '../list-menu-shared.js';
import { escapeHtml } from '../../utils/html-utils.js';
import { AOTY_TITLE } from '../aoty-actions.js';
import { LIST_DOWNLOADS } from '../file-export.js';

const DOWNLOAD_TRANSITION_MS = 200;

function actionButton(name, icon, text, color = 'text-gray-400') {
  return `<button data-action="${name}" class="w-full text-left py-3 px-4 hover:bg-gray-800 rounded-sm${name === 'delete' ? ' text-danger' : ''}">
    <i class="fas ${icon} mr-3 ${color}"></i><span>${escapeHtml(text)}</span>
  </button>`;
}

function ownedActions(config) {
  return [
    actionButton('edit', 'fa-edit', 'Edit Details'),
    config.hasYear &&
      actionButton(
        'toggle-main',
        config.mainIconClass,
        config.mainToggleText,
        'text-yellow-500'
      ),
    actionButton('send-to-service', 'fa-paper-plane', config.musicServiceText),
    actionButton('share-listening-room', 'fa-link', config.listeningRoomText),
    config.isInCollection &&
      actionButton(
        'move-to-collection',
        'fa-folder-open',
        'Move to Collection'
      ),
    actionButton('delete', 'fa-trash', 'Delete List', ''),
  ]
    .filter(Boolean)
    .join('');
}

function renderListSheet(name, config) {
  const downloads = LIST_DOWNLOADS.map(
    ({ format, icon }) => `
    <button data-action="download-${format}" class="w-full text-left py-2.5 px-3 hover:bg-gray-800 rounded-sm flex items-center">
      <i class="fas ${icon} mr-3 text-gray-400 text-sm"></i>
      <span class="text-sm">Download as ${format.toUpperCase()}</span>
    </button>`
  ).join('');
  return `
    <h3 class="font-semibold text-white mb-4">${escapeHtml(name)}</h3>
    <div class="download-section">
      <button data-action="download-toggle" aria-expanded="false"
              class="w-full flex items-center justify-between py-3 px-4 hover:bg-gray-800 rounded-sm">
        <span><i class="fas fa-download mr-3 text-gray-400"></i>Download List...</span>
        <i class="fas fa-chevron-down text-ornament text-xs transition-transform duration-200" data-download-chevron></i>
      </button>
      <div data-download-options class="hidden overflow-hidden transition-all duration-200 ease-out" style="max-height: 0;">
        <div class="ml-4 border-l-2 border-gray-700 pl-4 py-1">${downloads}</div>
      </div>
    </div>
    ${config ? ownedActions(config) : actionButton('copy-link', 'fa-link', 'Copy Link')}
    <button data-action="cancel" class="w-full text-center py-3 px-4 mt-2 bg-gray-800 rounded-sm">Cancel</button>`;
}

function bindDownloadToggle(sheet) {
  const toggle = sheet.querySelector('[data-action="download-toggle"]');
  const options = sheet.querySelector('[data-download-options]');
  const chevron = sheet.querySelector('[data-download-chevron]');
  let expanded = false;
  toggle.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    expanded = !expanded;
    toggle.setAttribute('aria-expanded', String(expanded));
    if (chevron)
      chevron.style.transform = expanded ? 'rotate(180deg)' : 'rotate(0deg)';
    if (expanded) {
      options.classList.remove('hidden');
      void options.offsetHeight;
      options.style.maxHeight = `${options.scrollHeight}px`;
    } else {
      options.style.maxHeight = '0';
      setTimeout(() => {
        if (!expanded) options.classList.add('hidden');
      }, DOWNLOAD_TRANSITION_MS);
    }
  });
}

function bindOwnedActions(bind, listId, config, deps) {
  const {
    listMenuActions: actions,
    getLockedYears,
    showMobileCollectionPicker,
  } = deps;
  const edit = bind('edit', () => actions.renameList(listId));
  const remove = bind('delete', () => actions.deleteList(listId));
  const move = bind('move-to-collection', () =>
    showMobileCollectionPicker(listId)
  );
  bind('share-listening-room', () => actions.shareToListeningRoom(listId));
  bind('send-to-service', () => actions.sendToMusicService(listId));
  const main = bind('toggle-main', () => actions.toggleMainForList(listId));
  if (main)
    configureListMenuLocks(main, config, getLockedYears, [edit, remove, move]);
}

export function createMobileListActionMenu(deps = {}) {
  const {
    createActionSheet,
    getListMetadata,
    getSortedGroups,
    getCurrentUser,
    listMenuActions,
  } = deps;
  return function showMobileListMenu(listId, { aotyYear } = {}) {
    const listMeta = aotyYear ? null : getListMetadata(listId);
    const name = aotyYear
      ? `${AOTY_TITLE} ${aotyYear}`
      : listMeta?.name || listId;
    const config = aotyYear
      ? null
      : buildListMenuConfig({
          listMeta,
          groups: getSortedGroups?.() ?? [],
          currentUser: getCurrentUser(),
        });
    const { sheet, close } = createActionSheet({
      contentHtml: renderListSheet(name, config),
      zIndex: '60',
      lgHidden: false,
    });

    function bind(name, run) {
      const button = sheet.querySelector(`[data-action="${name}"]`);
      button?.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        close();
        return run();
      });
      return button;
    }

    bindDownloadToggle(sheet);
    for (const { format } of LIST_DOWNLOADS) {
      bind(`download-${format}`, () =>
        aotyYear
          ? listMenuActions.aoty.download(aotyYear, format)
          : listMenuActions.downloadList(listId, format)
      );
    }
    if (aotyYear) {
      bind('copy-link', () => listMenuActions.aoty.copyLink(aotyYear));
    } else {
      bindOwnedActions(bind, listId, config, deps);
    }
  };
}
