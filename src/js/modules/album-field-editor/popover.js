import { escapeHtml } from '../../utils/html-utils.js';
import { createAnchoredPopover } from '../anchored-popover.js';
import { setFieldLocked } from '../list-lock-controls.js';
import { stateEvents } from '../state-events.js';
import { mountSelection } from './selection.js';
import { mountComment } from './comment.js';

const TITLES = {
  tracks: 'tracks',
  country: 'Country',
  genre_1: 'Genre 1',
  genre_2: 'Genre 2',
  comments: 'Comment',
  comments_2: 'Comment 2',
};

export function bindFieldTrigger(cell, field, locked) {
  setFieldLocked(cell, locked);
  cell.dataset.fieldTrigger = field;
  cell.setAttribute('role', 'button');
  cell.setAttribute('aria-haspopup', 'dialog');
  cell.setAttribute('aria-expanded', 'false');
  cell.setAttribute('aria-description', `Edit ${TITLES[field]}`);
  cell.onkeydown = (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    cell.click();
  };
}

function albumSubtitle(album) {
  return [album.artist, album.album].filter(Boolean).join(' · ');
}

function renderHeader(title, album) {
  return `<div class="af-head">
    <div>
      <h2 id="albumFieldTitle">${title}</h2>
      <p id="albumFieldAlbum">${escapeHtml(albumSubtitle(album))}</p>
    </div>
    <button type="button" aria-label="Close" data-cancel><i class="fas fa-times" aria-hidden="true"></i></button>
  </div>`;
}

export function createFieldPopover({
  getCurrentList,
  getListData,
  attachEmojiAutocomplete,
}) {
  let active = null;

  function watchItem(shell, listId, album, field, refreshSelection) {
    const subtitle = shell.root.querySelector('#albumFieldAlbum');
    return stateEvents.subscribe(['view', `list:${listId}`], () => {
      const index = shell.anchorElement.closest('.album-row')?.dataset.index;
      const item = getListData(listId)?.[Number(index)];
      if (
        getCurrentList() !== listId ||
        !item ||
        item._id !== album._id ||
        item.album_id !== album.album_id
      )
        return shell.close();
      subtitle.textContent = albumSubtitle(item);
      refreshSelection?.(item[field] || '');
      shell.place();
    });
  }

  function open(anchor, album, field, editor) {
    if (active?.anchorElement === anchor) return active.dismiss();
    const listId = getCurrentList();
    const title = TITLES[field];
    const { draft } = editor;
    let detach, unsubscribe;
    const shell = createAnchoredPopover({
      anchor,
      id: 'albumFieldEditor',
      className: 'album-field-editor',
      labelledBy: 'albumFieldTitle',
      owns: (target) => draft && target.closest?.('.emoji-autocomplete-panel'),
      onCancel: () => draft?.discard(),
      onOutside: () => {
        if (draft && !draft.saving) void draft.save({ dismissing: true });
      },
      onClose: () => {
        detach?.();
        unsubscribe?.();
        anchor.setAttribute('aria-expanded', 'false');
        anchor.removeAttribute('aria-controls');
        active = null;
      },
    });
    active = shell;
    anchor.setAttribute('aria-expanded', 'true');
    anchor.setAttribute('aria-controls', shell.root.id);
    shell.root.setAttribute('aria-describedby', 'albumFieldAlbum');
    shell.root.innerHTML = renderHeader(title, album);
    shell.root.addEventListener('click', (event) => {
      if (event.target.closest('[data-cancel]')) shell.cancel();
    });
    let refreshSelection;
    if (draft) {
      detach = mountComment(shell, { title, draft, attachEmojiAutocomplete });
    } else {
      refreshSelection = mountSelection(shell, {
        ...editor,
        title,
        field,
        save(value) {
          shell.close(true);
          editor.save(value);
        },
      });
    }
    if (shell.root.isConnected)
      unsubscribe = watchItem(shell, listId, album, field, refreshSelection);
    else detach?.();
  }
  return { open };
}
