import {
  albumRowActionHTML,
  albumRowHTML,
  albumRowLabel,
  createListMembership,
} from './add-album-modal-view.js';

function updateRowState(element, row) {
  element.tabIndex = row.inList ? -1 : 0;
  element.setAttribute('aria-label', albumRowLabel(row));
  element.setAttribute('aria-disabled', String(row.inList));
}

/** Keep live membership changes local to the action, preserving focus and covers. */
export function createAlbumRows({ doc, list, stateEvents, getListData }) {
  const rows = new WeakMap();
  let unsubscribe;

  function watch(listId) {
    unsubscribe?.();
    if (!listId) return;
    unsubscribe = stateEvents.subscribe(`list:${listId}`, () => {
      const membership = createListMembership(getListData(listId));
      for (const element of list.children) {
        const row = rows.get(element);
        if (!row) continue;
        const inList = membership.has(row);
        if (row.inList === inList) continue;
        row.inList = inList;
        updateRowState(element, row);
        element.querySelector('.add-album-add, .add-album-in-list').outerHTML =
          albumRowActionHTML(inList);
      }
    });
  }

  function createRow(details, membership, onSelect) {
    const row = { ...details, id: details.releaseGroupId };
    row.inList = membership.has(row);
    const element = doc.createElement('div');
    rows.set(element, row);
    element.className = 'add-album-row';
    element.dataset.albumIndex = row.index;
    element.dataset.albumId = row.id;
    element.dataset.type = row.type || '';
    element.innerHTML = albumRowHTML(row);
    element.setAttribute('role', 'button');
    updateRowState(element, row);
    element.onclick = () => {
      if (!row.inList) return onSelect();
    };
    element.onkeydown = (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      element.onclick();
    };
    return element;
  }

  return { createRow, watch, stop: () => unsubscribe?.() };
}
