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

  it('builds a labelled section around the group elements', async () => {
    const { createSidebarSection } = await load();
    const made = [];
    const doc = {
      createElement(tag) {
        const el = {
          tag,
          dataset: {},
          attrs: {},
          children: [],
          setAttribute(k, v) {
            this.attrs[k] = v;
          },
          appendChild(c) {
            this.children.push(c);
          },
          append(...c) {
            this.children.push(...c);
          },
        };
        made.push(el);
        return el;
      },
    };
    const groupEl = { tag: 'div' };
    const section = createSidebarSection(
      doc,
      'collections',
      [groupEl],
      'mobile-'
    );
    const [label, body] = section.children;
    assert.strictEqual(section.dataset.sidebarSection, 'collections');
    assert.strictEqual(label.textContent, 'Collections');
    assert.strictEqual(section.attrs['aria-labelledby'], label.id);
    assert.strictEqual(label.id, 'mobile-sidebar-collections-label');
    assert.deepStrictEqual(body.children, [groupEl]);
  });
});
