/**
 * Tests for the sidebar Album of the Year section and its read-only view.
 */
const { describe, it, mock } = require('node:test');
const assert = require('node:assert');

const YEARS = [
  { year: 2025, totalAlbums: 22 },
  { year: 2024, totalAlbums: 1 },
];

function stubDoc() {
  return {
    activeElement: null,
    defaultView: {},
    getElementById: () => null,
    querySelectorAll: () => [],
    createElement: () => ({}),
  };
}

describe('Album of the Year sidebar section', () => {
  let nav;
  it('loads', async () => {
    nav = await import('../src/js/modules/aoty-nav.js');
  });

  it('is left out while no year is revealed', () => {
    assert.strictEqual(
      nav.renderAotyRootHtml({ expanded: true, years: [], activeYear: null }),
      ''
    );
  });

  it('lists each revealed year with its album count', () => {
    const html = nav.renderAotyRootHtml({
      expanded: true,
      years: YEARS,
      activeYear: 2025,
    });
    assert.ok(html.includes('Album of the Year'));
    assert.ok(html.includes('aria-expanded="true"'));
    assert.match(
      html,
      /data-aoty-year="2025" class="[^"]*active" aria-current="page"/
    );
    assert.match(html, /data-aoty-year="2024" class="[^"]*text-gray-300"/);
    assert.ok(html.includes('title="22 albums">22<'));
    assert.ok(html.includes('title="1 album">1<'));
  });

  it('hides the years when collapsed and keeps ids unique on mobile', () => {
    const collapsed = nav.renderAotyRootHtml({
      expanded: false,
      years: YEARS,
      activeYear: null,
    });
    assert.ok(collapsed.includes('aria-expanded="false"'));
    assert.ok(!collapsed.includes('data-aoty-year'));
    const mobile = nav.renderAotyRootHtml({
      expanded: true,
      years: YEARS,
      activeYear: null,
      isMobile: true,
    });
    assert.ok(mobile.includes('id="mobile-aoty-root-content"'));
  });

  it('fetches the revealed years once and keeps them', async () => {
    const apiCall = mock.fn(async () => ({ years: YEARS }));
    const aotyNav = nav.createAotyNav({ apiCall, doc: stubDoc() });
    await aotyNav.refresh();
    assert.strictEqual(apiCall.mock.calls.length, 1);
    assert.strictEqual(
      apiCall.mock.calls[0].arguments[0],
      '/api/revealed-years'
    );
    assert.deepStrictEqual(aotyNav.getYears(), YEARS);
  });

  it('keeps the section hidden when the years cannot load', async () => {
    const warn = mock.method(console, 'warn', () => {});
    const aotyNav = nav.createAotyNav({
      apiCall: async () => {
        throw new Error('offline');
      },
      doc: stubDoc(),
    });
    await aotyNav.refresh();
    assert.deepStrictEqual(aotyNav.getYears(), []);
    warn.mock.restore();
  });
});

describe('Album of the Year view', () => {
  let view;
  it('loads', async () => {
    view = await import('../src/js/modules/aoty-view.js');
  });

  it('counts the lists in the eyebrow', () => {
    assert.deepStrictEqual(view.aotyEyebrowDetails({ participantCount: 7 }), [
      '7 lists',
    ]);
    assert.deepStrictEqual(view.aotyEyebrowDetails({ participantCount: 1 }), [
      '1 list',
    ]);
    assert.deepStrictEqual(view.aotyEyebrowDetails({}), []);
  });

  it('enters a read-only view, loads the year and clears it again', async () => {
    const enterView = mock.fn();
    const onActiveChange = mock.fn();
    const apiCall = mock.fn(async () => ({ data: { albums: [] } }));
    const aoty = view.createAotyView({
      apiCall,
      enterView,
      onActiveChange,
      doc: stubDoc(),
    });

    await aoty.select(2025);
    assert.deepStrictEqual(enterView.mock.calls[0].arguments, [
      'Album of the Year 2025',
    ]);
    assert.strictEqual(
      apiCall.mock.calls[0].arguments[0],
      '/api/aggregate-list/2025'
    );
    assert.strictEqual(aoty.getActiveYear(), 2025);

    aoty.clearSelection();
    assert.strictEqual(aoty.getActiveYear(), null);
    assert.strictEqual(onActiveChange.mock.calls.length, 2);
  });

  it('reports a failed load', async () => {
    const showToast = mock.fn();
    const aoty = view.createAotyView({
      apiCall: async () => {
        throw new Error('nope');
      },
      enterView: () => {},
      showToast,
      doc: stubDoc(),
    });
    await aoty.select(2024);
    assert.deepStrictEqual(showToast.mock.calls[0].arguments, [
      'Error loading Album of the Year',
      'error',
    ]);
  });
});

describe('GET /api/revealed-years handler', () => {
  it('returns each revealed year with its album count', async () => {
    const {
      createAggregateListHandlers,
    } = require('../routes/aggregate-list/handlers');
    const handlers = createAggregateListHandlers({
      aggregateList: {
        getRevealedYears: async () => [
          { year: 2025, revealed_at: new Date(), total_albums: 22 },
        ],
      },
    });
    let body;
    await handlers.getRevealedYears({}, { json: (b) => (body = b) });
    assert.deepStrictEqual(body, { years: [{ year: 2025, totalAlbums: 22 }] });
  });
});
