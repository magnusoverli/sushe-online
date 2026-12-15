/**
 * Mobile drag ghost: it is lifted out of the scrolling list into a fixed
 * layer that carries the list's classes, and the layer goes away on drop.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert');

const load = () => import('../src/js/modules/drag-ghost-layer.js');

function fakeDoc() {
  const body = { children: [], appendChild: (el) => body.children.push(el) };
  const doc = {
    body,
    createElement: () => {
      const el = {
        className: '',
        attrs: {},
        children: [],
        setAttribute: (k, v) => (el.attrs[k] = v),
        appendChild: (c) => el.children.push(c),
        remove: () => (body.children = body.children.filter((c) => c !== el)),
      };
      return el;
    },
  };
  return doc;
}

describe('drag ghost layer', () => {
  it('moves the ghost into a fixed layer with the list classes', async () => {
    const { createDragGhostLayer, GHOST_LAYER_CLASS } = await load();
    const doc = fakeDoc();
    const ghost = { id: 'ghost' };
    const layer = createDragGhostLayer({ doc });
    layer.lift(ghost, { className: 'mobile-album-list lg:hidden' });
    assert.strictEqual(doc.body.children.length, 1);
    const el = doc.body.children[0];
    assert.strictEqual(
      el.className,
      `mobile-album-list lg:hidden ${GHOST_LAYER_CLASS}`
    );
    assert.deepStrictEqual(el.children, [ghost]);
    assert.strictEqual(el.attrs['aria-hidden'], 'true');
  });

  it('removes the layer on drop, and replaces a stale one on lift', async () => {
    const { createDragGhostLayer } = await load();
    const doc = fakeDoc();
    const layer = createDragGhostLayer({ doc });
    layer.lift({}, { className: 'a' });
    layer.lift({}, { className: 'b' });
    assert.strictEqual(doc.body.children.length, 1);
    layer.drop();
    assert.strictEqual(doc.body.children.length, 0);
    layer.drop();
  });

  it('does nothing without a ghost', async () => {
    const { createDragGhostLayer } = await load();
    const doc = fakeDoc();
    createDragGhostLayer({ doc }).lift(null, { className: 'a' });
    assert.strictEqual(doc.body.children.length, 0);
  });
});
