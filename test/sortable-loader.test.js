const { test } = require('node:test');
const assert = require('node:assert/strict');

test('SortableJS loads a stable version once and reuses its constructor', async () => {
  const previousWindow = global.window;
  global.window = {};
  try {
    const { loadSortable } =
      await import('../src/js/modules/sortable-loader.js');
    const pending = loadSortable();
    assert.equal(loadSortable(), pending);
    const constructor = await pending;
    assert.equal(typeof constructor, 'function');
    assert.equal(constructor.version, '1.15.7');
    assert.equal(global.window.Sortable, constructor);
    assert.equal(await loadSortable(), constructor);
  } finally {
    if (previousWindow === undefined) delete global.window;
    else global.window = previousWindow;
  }
});
