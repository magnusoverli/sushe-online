const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  createTrackSelection,
} = require('../src/js/modules/track-selection.js');

test('refreshes the album display only after the picked track is saved', async (t) => {
  const pending = Promise.withResolvers();
  const updateTrackPick = t.mock.fn(() => pending.promise);
  const refreshAlbumDisplay = t.mock.fn();
  const item = { _id: 'item', tracks: [{ name: 'First' }] };
  const listeners = {};
  const root = {
    ownerDocument: { activeElement: null },
    contains: () => false,
    addEventListener: (event, listener) => {
      listeners[event] = listener;
    },
    querySelector: () => null,
  };
  const trackSelection = createTrackSelection({
    refreshAlbumDisplay,
    getListData: (listId) => (listId === 'list' ? [item] : []),
    getCurrentListId: () => 'list',
    trackPickService: { updateTrackPick },
    createActionSheet({ onClose }) {
      t.after(onClose);
      return {
        sheet: { classList: { add() {} }, querySelector: () => root },
        close: onClose,
      };
    },
  });
  trackSelection.openTrackPicker({ itemId: item._id });
  assert.match(root.innerHTML, /First/);
  const button = {
    dataset: { tpPick: 'primary' },
    closest: () => ({ dataset: { tpRow: 'First' } }),
  };
  listeners.click({ target: { closest: () => button }, stopPropagation() {} });
  assert.deepEqual(updateTrackPick.mock.calls[0].arguments, [
    'item',
    'First',
    'primary',
  ]);
  assert.equal(refreshAlbumDisplay.mock.callCount(), 0);
  pending.resolve();
  await pending.promise;
  assert.equal(refreshAlbumDisplay.mock.callCount(), 1);
});
