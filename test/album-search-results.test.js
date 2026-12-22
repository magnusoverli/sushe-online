const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');

function createClassList(initial = []) {
  const classes = new Set(initial);
  return {
    add: (...items) => items.forEach((item) => classes.add(item)),
    remove: (...items) => items.forEach((item) => classes.delete(item)),
    contains: (item) => classes.has(item),
  };
}

function createElement() {
  return {
    classList: createClassList(['hidden']),
    innerHTML: '',
    scrollTop: 0,
    style: {
      setProperty(key, value) {
        this[key] = value;
      },
    },
    addEventListener() {},
    setAttribute() {},
    removeAttribute() {},
    getBoundingClientRect() {
      return { bottom: 20, left: 10, width: 240 };
    },
    querySelectorAll() {
      return [];
    },
  };
}

function createDoc(panel) {
  const input = createElement();
  const container = createElement();
  return {
    body: {
      appendChild() {},
    },
    createElement() {
      return panel;
    },
    getElementById(id) {
      if (id === 'albumSearchInput') return input;
      if (id === 'albumSearchContainer') return container;
      return null;
    },
  };
}

function createManualWin() {
  const frames = [];
  const timers = [];
  return {
    frames,
    timers,
    requestAnimationFrame(callback) {
      frames.push(callback);
      return callback;
    },
    setTimeout(callback) {
      timers.push(callback);
      return callback;
    },
    clearTimeout(handle) {
      const index = timers.indexOf(handle);
      if (index !== -1) timers.splice(index, 1);
    },
  };
}

describe('album search result surfaces', () => {
  let createResultsPanel;
  let createMobileResults;

  beforeEach(async () => {
    ({ createResultsPanel } =
      await import('../src/js/modules/album-search-results.js'));
    ({ createMobileResults } =
      await import('../src/js/modules/mobile-album-search-results.js'));
  });

  it('tracks the rendered desktop query for reopening cached results', () => {
    const panelEl = createElement();
    const panel = createResultsPanel({ doc: createDoc(panelEl) });

    panel.render({ results: [] }, 'kid a');

    assert.strictEqual(panel.hasRenderedQuery('kid a'), true);
    assert.strictEqual(panel.hasRenderedQuery('kid b'), false);
  });

  it('tracks the rendered mobile query for reopening cached results', () => {
    const panelEl = createElement();
    const panel = createMobileResults({ doc: createDoc(panelEl) });

    panel.render({ results: [] }, 'kid a');

    assert.strictEqual(panel.hasRenderedQuery('kid a'), true);
    assert.strictEqual(panel.hasRenderedQuery('kid b'), false);
  });

  it('does not select an old match after a failed search', () => {
    const panel = createResultsPanel({
      doc: createDoc(createElement()),
      onSelect: () => assert.fail('selected stale result'),
    });
    panel.render({ results: [{ albumId: '1', album: 'Kid A' }] }, 'kid');
    panel.renderMessage('Unavailable');
    panel.selectActive();
    assert.strictEqual(panel.hasRenderedQuery('kid'), false);
  });

  for (const surface of ['desktop', 'mobile']) {
    it(`${surface} selects only a current result inside its own panel`, () => {
      const selected = [];
      const panelEl = createElement();
      const row = { getAttribute: () => '1' };
      panelEl.contains = (node) => node === row;
      const create =
        surface === 'desktop' ? createResultsPanel : createMobileResults;
      const panel = create({
        doc: createDoc(panelEl),
        win: createManualWin(),
        onSelect: (album) => selected.push(album),
      });
      const results = [{ albumId: '1' }, { albumId: '2', album: '<Title>' }];
      panel.render({ results, truncated: true }, 'title');
      assert.match(panelEl.innerHTML, /Showing the first 2/);
      assert.match(panelEl.innerHTML, /&lt;Title&gt;/);
      assert.strictEqual(
        panel.handleClick({ closest: () => ({ ...row }) }),
        false
      );
      const target = { closest: () => row };
      assert.strictEqual(panel.handleClick(target), true);
      assert.strictEqual(selected[0], results[1]);
      row.getAttribute = () => 'invalid';
      assert.strictEqual(panel.handleClick(target), true);
      row.getAttribute = () => '1';
      panel.invalidate();
      assert.strictEqual(panel.handleClick(target), true);
      assert.strictEqual(selected.length, 1);
    });
  }

  it('uses distinct option ids for desktop and mobile result surfaces', () => {
    const result = {
      albumId: 'album-1',
      album: 'Kid A',
      artist: 'Radiohead',
      listName: 'Favorites',
    };
    const desktopEl = createElement();
    const mobileEl = createElement();

    createResultsPanel({ doc: createDoc(desktopEl) }).render(
      { results: [result] },
      'kid'
    );
    createMobileResults({ doc: createDoc(mobileEl) }).render(
      { results: [result] },
      'kid'
    );

    assert.match(desktopEl.innerHTML, /id="albumSearchResult-0"/);
    assert.match(mobileEl.innerHTML, /id="mobileAlbumSearchResult-0"/);
    assert.doesNotMatch(mobileEl.innerHTML, /id="albumSearchResult-0"/);
  });

  it('ignores a stale mobile open frame after close starts', () => {
    const panelEl = createElement();
    const win = createManualWin();
    const panel = createMobileResults({ doc: createDoc(panelEl), win });

    panel.render({ results: [] }, 'kid a');
    panel.close();
    win.frames.forEach((callback) => callback());
    win.timers.forEach((callback) => callback());

    assert.strictEqual(panelEl.classList.contains('is-open'), false);
    assert.strictEqual(panelEl.classList.contains('hidden'), true);
  });
});
