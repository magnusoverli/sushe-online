const { describe, it } = require('node:test');
const assert = require('node:assert');

describe('row-selection', async () => {
  const {
    createEmptySelection,
    getRangeKeys,
    getNextSelection,
    pruneSelection,
  } = await import('../src/js/utils/row-selection.js');

  const keys = ['a', 'b', 'c', 'd', 'e'];
  const stateOf = (selected, anchor) => ({
    selected: new Set(selected),
    anchor,
  });
  const click = (state, key, modifiers = {}) =>
    getNextSelection(state, { key, orderedKeys: keys, ...modifiers });

  describe('getRangeKeys', () => {
    it('returns keys between anchor and target in list order', () => {
      assert.deepStrictEqual(getRangeKeys(keys, 'b', 'd'), ['b', 'c', 'd']);
    });

    it('works when the target is above the anchor', () => {
      assert.deepStrictEqual(getRangeKeys(keys, 'd', 'b'), ['b', 'c', 'd']);
    });

    it('returns [] when a key is not in the list', () => {
      assert.deepStrictEqual(getRangeKeys(keys, 'x', 'b'), []);
    });
  });

  describe('getNextSelection', () => {
    it('plain click selects only the clicked row and anchors it', () => {
      const next = click(stateOf(['a', 'b'], 'a'), 'd');
      assert.deepStrictEqual([...next.selected], ['d']);
      assert.strictEqual(next.anchor, 'd');
    });

    it('plain click on the only selected row clears the selection', () => {
      const next = click(stateOf(['c'], 'c'), 'c');
      assert.strictEqual(next.selected.size, 0);
      assert.strictEqual(next.anchor, null);
    });

    it('plain click on one of several selected rows keeps only that row', () => {
      const next = click(stateOf(['a', 'b', 'c'], 'a'), 'b');
      assert.deepStrictEqual([...next.selected], ['b']);
      assert.strictEqual(next.anchor, 'b');
    });

    it('additive click toggles a row on and moves the anchor', () => {
      const next = click(stateOf(['a'], 'a'), 'c', { additive: true });
      assert.deepStrictEqual([...next.selected].sort(), ['a', 'c']);
      assert.strictEqual(next.anchor, 'c');
    });

    it('additive click toggles a selected row off', () => {
      const next = click(stateOf(['a', 'c'], 'c'), 'a', { additive: true });
      assert.deepStrictEqual([...next.selected], ['c']);
    });

    it('range click replaces the selection with anchor..row and keeps the anchor', () => {
      const next = click(stateOf(['a', 'e'], 'b'), 'd', { range: true });
      assert.deepStrictEqual([...next.selected], ['b', 'c', 'd']);
      assert.strictEqual(next.anchor, 'b');
    });

    it('additive range click adds anchor..row to the selection', () => {
      const next = click(stateOf(['e'], 'b'), 'c', {
        additive: true,
        range: true,
      });
      assert.deepStrictEqual([...next.selected].sort(), ['b', 'c', 'e']);
    });

    it('range click without an anchor starts a selection on that row', () => {
      const next = click(createEmptySelection(), 'c', { range: true });
      assert.deepStrictEqual([...next.selected], ['c']);
      assert.strictEqual(next.anchor, 'c');
    });

    it('does not mutate the previous state', () => {
      const previous = stateOf(['a'], 'a');
      click(previous, 'b', { additive: true });
      assert.deepStrictEqual([...previous.selected], ['a']);
    });
  });

  describe('pruneSelection', () => {
    it('returns the same state when everything is still present', () => {
      const state = stateOf(['a'], 'a');
      assert.strictEqual(pruneSelection(state, new Set(keys)), state);
    });

    it('drops keys and the anchor that left the list', () => {
      const next = pruneSelection(stateOf(['a', 'x'], 'x'), new Set(keys));
      assert.deepStrictEqual([...next.selected], ['a']);
      assert.strictEqual(next.anchor, null);
    });
  });
});

describe('album-list-utils list item identity', async () => {
  const { isSameListItem, getListItemKey } =
    await import('../src/js/utils/album-list-utils.js');

  it('matches the same object, the same _id, or the same album_id', () => {
    const album = { _id: 'i1', album_id: 'a1' };
    assert.strictEqual(isSameListItem(album, album), true);
    assert.strictEqual(isSameListItem(album, { _id: 'i1' }), true);
    assert.strictEqual(isSameListItem({ album_id: 'a1' }, album), true);
    assert.strictEqual(
      isSameListItem(album, { _id: 'i2', album_id: 'a2' }),
      false
    );
  });

  it('does not match entries without ids unless they are the same object', () => {
    assert.strictEqual(
      isSameListItem({ artist: 'A', album: 'B' }, { artist: 'A', album: 'B' }),
      false
    );
    assert.strictEqual(isSameListItem(null, {}), false);
  });

  it('keys entries by _id, then album_id, then identity', () => {
    assert.strictEqual(
      getListItemKey({ _id: 'i1', album_id: 'a1' }),
      'item:i1'
    );
    assert.strictEqual(getListItemKey({ album_id: 'a1' }), 'album:a1');
    assert.strictEqual(
      getListItemKey({ artist: 'Art', album: 'Alb', release_date: '2020' }),
      'identity:art::alb::2020'
    );
  });
});
