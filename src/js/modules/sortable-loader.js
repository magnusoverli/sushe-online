let sortablePromise = null;

export function loadSortable() {
  if (window.Sortable) {
    return Promise.resolve(window.Sortable);
  }

  if (!sortablePromise) {
    sortablePromise = import('sortablejs/Sortable.min.js')
      .then(({ default: Sortable }) => {
        window.Sortable = Sortable;
        return Sortable;
      })
      .catch((error) => {
        sortablePromise = null;
        throw error;
      });
  }

  return sortablePromise;
}
