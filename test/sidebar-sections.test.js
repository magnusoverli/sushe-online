const { describe, it } = require('node:test');
const assert = require('node:assert');

const load = () => import('../src/js/modules/sidebar-sections.js');

describe('sidebar sections', () => {
  const groups = [
    { _id: 'y2019', year: 2019, isYearGroup: true },
    { _id: 'c-90s', year: null, isYearGroup: false },
    { _id: 'y2026', year: 2026, isYearGroup: true },
    { _id: 'c-island', year: null, isYearGroup: false },
    { _id: 'y2024', year: 2024, isYearGroup: true },
  ];

  it('puts years newest first and keeps collections in their own order', async () => {
    const { splitSidebarSections } = await load();
    const { years, collections } = splitSidebarSections(groups);
    assert.deepStrictEqual(
      years.map((g) => g.year),
      [2026, 2024, 2019]
    );
    assert.deepStrictEqual(
      collections.map((g) => g._id),
      ['c-90s', 'c-island']
    );
  });

  it('does not reorder the groups it is given', async () => {
    const { splitSidebarSections } = await load();
    const copy = [...groups];
    splitSidebarSections(copy);
    assert.deepStrictEqual(copy, groups);
  });

  it('sends every year newest first, then collections as dropped', async () => {
    const { buildGroupReorder } = await load();
    assert.deepStrictEqual(buildGroupReorder(groups, ['c-island', 'c-90s']), [
      'y2026',
      'y2024',
      'y2019',
      'c-island',
      'c-90s',
    ]);
  });

  function fakeDoc() {
    const make = (tag) => {
      const classes = new Set();
      const el = {
        tag,
        dataset: {},
        attrs: {},
        children: [],
        listeners: {},
        classList: {
          toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
          contains: (name) => classes.has(name),
        },
        setAttribute(k, v) {
          this.attrs[k] = String(v);
        },
        getAttribute(k) {
          return this.attrs[k] ?? null;
        },
        appendChild(c) {
          this.children.push(c);
        },
        append(...c) {
          this.children.push(...c);
        },
        addEventListener(type, fn) {
          this.listeners[type] = fn;
        },
        set innerHTML(html) {
          this._html = html;
          this.chevron = html.includes('section-chevron') ? make('i') : null;
        },
        get innerHTML() {
          return this._html;
        },
        querySelector(selector) {
          if (selector === '.section-chevron') return this.chevron;
          const match = (c) =>
            (selector === '[data-sidebar-section-toggle]' &&
              c.dataset?.sidebarSectionToggle) ||
            (selector === '.sidebar-section-groups' &&
              c.className === 'sidebar-section-groups');
          return this.children.find(match) || null;
        },
      };
      return el;
    };
    return { createElement: make };
  }

  it('builds a labelled, collapsible section around the groups', async () => {
    const { createSidebarSection } = await load();
    const toggles = [];
    const groupEl = { tag: 'div' };
    const section = createSidebarSection(fakeDoc(), 'collections', [groupEl], {
      idPrefix: 'mobile-',
      onToggle: (key, expanded) => toggles.push([key, expanded]),
    });
    const [toggle, body] = section.children;
    assert.strictEqual(section.dataset.sidebarSection, 'collections');
    assert.match(toggle.innerHTML, />Collections</);
    assert.strictEqual(section.attrs['aria-labelledby'], toggle.id);
    assert.strictEqual(toggle.id, 'mobile-sidebar-collections-label');
    assert.strictEqual(toggle.attrs['aria-controls'], body.id);
    assert.strictEqual(toggle.attrs['aria-expanded'], 'true');
    assert.strictEqual(body.hidden, false);
    assert.deepStrictEqual(body.children, [groupEl]);
    toggle.listeners.click();
    assert.deepStrictEqual(toggles, [['collections', false]]);
  });

  it('renders a folded section with its groups hidden', async () => {
    const { createSidebarSection, setSectionExpanded } = await load();
    const section = createSidebarSection(fakeDoc(), 'years', [], {
      expanded: false,
    });
    const [toggle, body] = section.children;
    assert.strictEqual(toggle.attrs['aria-expanded'], 'false');
    assert.strictEqual(body.hidden, true);
    assert.strictEqual(body.inert, true);
    assert.ok(toggle.chevron.classList.contains('fa-chevron-right'));
    setSectionExpanded(section, true);
    assert.strictEqual(body.hidden, false);
    assert.ok(toggle.chevron.classList.contains('fa-chevron-down'));
  });

  it('remembers folded sections per user, open by default', async () => {
    const { createSectionExpandStore } = await load();
    const data = new Map();
    const storage = {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => data.set(k, v),
    };
    let scope = 'user-1';
    const store = createSectionExpandStore({ storage, getScope: () => scope });
    assert.strictEqual(store.isExpanded('years'), true);
    store.setExpanded('years', false);
    assert.strictEqual(store.isExpanded('years'), false);
    assert.strictEqual(store.isExpanded('collections'), true);
    scope = 'user-2';
    assert.strictEqual(store.isExpanded('years'), true);
  });

  it('treats unreadable stored state as open', async () => {
    const { createSectionExpandStore } = await load();
    const store = createSectionExpandStore({
      storage: { getItem: () => '{not json' },
    });
    assert.strictEqual(store.isExpanded('years'), true);
  });
});
