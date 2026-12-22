const { before, beforeEach, describe, it } = require('node:test');
const assert = require('node:assert/strict');

let createListNav;
before(async () => {
  ({ createListNav } = await import('../src/js/modules/list-nav.js'));
});

function createElement() {
  const attrs = new Map();
  const buttons = new Map();
  const children = [];
  const listeners = new Map();
  return {
    children,
    dataset: {},
    style: {},
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute: (name, value) => attrs.set(name, String(value)),
    getAttribute: (name) => attrs.get(name) ?? null,
    addEventListener(type, handler, options) {
      listeners.set(type, { handler, options });
    },
    listeners,
    appendChild(child) {
      children.push(child);
      return child;
    },
    append(...nodes) {
      children.push(...nodes);
    },
    querySelector(selector) {
      if (selector === '.group-header-btn') return children[0].children[0];
      if (selector === '.group-lists') return children[1];
      if (
        !selector.startsWith('[data-') ||
        !this.innerHTML?.includes(selector.slice(1, -1))
      ) {
        return null;
      }
      if (!buttons.has(selector)) buttons.set(selector, createElement());
      return buttons.get(selector);
    },
  };
}

function installGlobal(t, key, value) {
  const descriptor = Object.getOwnPropertyDescriptor(global, key);
  Object.defineProperty(global, key, {
    configurable: true,
    writable: true,
    value,
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(global, key, descriptor);
    else delete global[key];
  });
}

beforeEach((t) => {
  const storage = new Map();
  installGlobal(t, 'document', {
    createElement,
    getElementById: () => null,
    querySelectorAll: () => [],
  });
  installGlobal(t, 'window', {});
  installGlobal(t, 'localStorage', {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  });
});

function mountSorting(t) {
  const live = new Map();
  const container = () => {
    const lists = {};
    const collections = {};
    return {
      addEventListener() {},
      querySelector: (selector) =>
        selector.includes('collections') ? collections : null,
      querySelectorAll: () => [
        {
          getAttribute: () => 'shared-group',
          querySelector: () => lists,
        },
      ],
    };
  };
  const desktop = container();
  const mobile = container();
  document.getElementById = (id) => (id === 'listNav' ? desktop : mobile);
  let created = 0;
  window.Sortable = class {
    constructor(element, options) {
      assert.equal(live.has(element), false, 'duplicate sortable');
      this.element = element;
      live.set(element, options);
      created++;
    }
    destroy() {
      live.delete(this.element);
    }
  };
  const apiCall = t.mock.fn();
  const nav = createListNav({ getLists: () => ({}), apiCall });
  return { live, nav, apiCall, created: () => created };
}

describe('Sidebar drag and drop', () => {
  it('requires touch and hold for list dragging only in the mobile sidebar', async (t) => {
    const { live, nav } = mountSorting(t);
    nav.updateListNav();
    await Promise.resolve();
    const lists = [...live.values()].filter(
      (options) => options.draggable === 'li'
    );
    assert.equal(lists.length, 2);
    const [desktop, mobile] = lists;
    assert.equal(desktop.delay, undefined);
    assert.equal(mobile.delayOnTouchOnly, true);
    assert.ok(mobile.delay > 0);
  });

  it('cancels superseded sorting setup and destroys both sidebar views', async (t) => {
    const { live, nav, created } = mountSorting(t);
    nav.updateListNav();
    nav.updateListNav();
    await Promise.resolve();
    assert.equal(created(), 4);
    assert.equal(live.size, 4);
    nav.updateListNav();
    assert.equal(live.size, 0);
    await Promise.resolve();
    assert.equal(live.size, 4);
    const getElementById = document.getElementById;
    document.getElementById = () => null;
    nav.updateListNav();
    assert.equal(live.size, 0);
    document.getElementById = getElementById;
    nav.updateListNav();
    document.getElementById = () => null;
    nav.updateListNav();
    await Promise.resolve();
    assert.equal(live.size, 0);
  });

  for (const [name, destination, url, body] of [
    [
      'reorders within a group',
      'one',
      '/api/lists/reorder',
      { groupId: 'one', order: ['b', 'a'] },
    ],
    [
      'moves to a different group',
      'two',
      '/api/lists/a/move',
      { groupId: 'two' },
    ],
  ]) {
    it(name, async (t) => {
      const { live, nav, apiCall } = mountSorting(t);
      nav.updateListNav();
      await Promise.resolve();
      const lists = Array.from(live.values()).find(
        (options) => options.draggable === 'li'
      );
      const item = (id) => ({
        classList: { remove() {} },
        querySelector: () => ({ getAttribute: () => id }),
      });
      const group = (id) => ({
        closest: () => ({ getAttribute: () => id }),
        querySelectorAll: () => [item('b'), item('a')],
      });
      await lists.onEnd({
        item: item('a'),
        from: group('one'),
        to: group(destination),
        oldIndex: 0,
        newIndex: 1,
      });
      assert.equal(apiCall.mock.callCount(), 1);
      const [endpoint, request] = apiCall.mock.calls[0].arguments;
      assert.equal(endpoint, url);
      assert.equal(request.method, 'POST');
      assert.deepEqual(JSON.parse(request.body), body);
    });
  }
});

function sidebar(lists, groups, actions = {}) {
  const nav = createListNav({
    getLists: () => lists,
    getListMetadata: (id) => lists[id],
    getGroups: () => groups,
    getSortedGroups: () => Object.values(groups),
    getCurrentList: () => null,
    getCurrentUser: () => ({ _id: 'user-1' }),
    ...actions,
  });
  return {
    nav,
    render(mobile = false) {
      const container = createElement();
      nav.renderListItems(container, mobile);
      return container.children;
    },
  };
}

const groups = {
  year: { _id: 'year', name: '2025', year: 2025, isYearGroup: true },
  collection: { _id: 'collection', name: 'Classics' },
};
const lists = {
  listYear: { name: 'Main', groupId: 'year', year: 2025 },
  listCollection: { name: 'Classics', groupId: 'collection' },
};

describe('Sidebar groups', () => {
  it('renders category expansion and mobile options as sibling controls', () => {
    const { render } = sidebar(lists, groups);
    const [years] = render(true);
    assert.equal(years.dataset.sidebarSection, 'years');
    const [wrapper, nested] = years.children[1].children[0].children;
    const [header, menu] = wrapper.children;
    assert.equal(wrapper.children.length, 2);
    assert.match(header.className, /sidebar-group-header/);
    assert.equal(header.getAttribute('aria-expanded'), 'true');
    assert.equal(
      header.getAttribute('aria-controls'),
      'mobile-sidebar-group-lists-year'
    );
    assert.doesNotMatch(header.innerHTML, /data-category-menu-btn/);
    assert.match(menu.className, /sidebar-menu-trigger/);
    assert.equal(menu.dataset.categoryMenuBtn, 'year');
    assert.equal(nested.id, header.getAttribute('aria-controls'));
    assert.match(nested.className, /sidebar-nested/);
    const [desktop] = render();
    assert.notEqual(nested.id, desktop.children[1].children[0].children[1].id);
  });

  it('isolates mobile menu touches and opens the tapped list or category', (t) => {
    const showMobileCategoryMenu = t.mock.fn();
    const showMobileListMenu = t.mock.fn();
    const { render } = sidebar(lists, groups, {
      showMobileCategoryMenu,
      showMobileListMenu,
    });
    const [years] = render(true);
    const [header, nested] = years.children[1].children[0].children;
    const categoryButton = header.children[1];
    const listButton = nested.children[0].querySelector('[data-list-menu-btn]');
    for (const button of [categoryButton, listButton]) {
      const event = {
        stopPropagation: t.mock.fn(),
        preventDefault: t.mock.fn(),
      };
      for (const type of ['touchstart', 'touchend']) {
        const { handler, options } = button.listeners.get(type);
        assert.equal(options.passive, true);
        handler(event);
      }
      assert.equal(event.stopPropagation.mock.callCount(), 2);
      assert.equal(event.preventDefault.mock.callCount(), 0);
      button.listeners.get('click').handler(event);
      assert.equal(event.stopPropagation.mock.callCount(), 3);
      assert.equal(event.preventDefault.mock.callCount(), 1);
    }
    assert.deepEqual(
      showMobileCategoryMenu.mock.calls.map((call) => call.arguments),
      [['year', '2025', true]]
    );
    assert.deepEqual(
      showMobileListMenu.mock.calls.map((call) => call.arguments),
      [['listYear']]
    );
  });

  it('orders years newest first, respects list sort order, and groups orphaned lists', () => {
    const { render } = sidebar(
      {
        ...lists,
        older: { name: 'Older', groupId: 'old' },
        last: { name: 'A', groupId: 'year', sortOrder: 5, isMain: true },
        middle: { name: 'Z', groupId: 'year', sortOrder: 2 },
        missing: { name: 'Missing', groupId: 'deleted' },
        loose: { name: 'Loose', groupId: null },
      },
      {
        old: { _id: 'old', name: '2024', year: 2024, isYearGroup: true },
        ...groups,
      }
    );
    const [years, collections] = render();
    const items = (section) =>
      section.children[1].children.map((group) => [
        group.getAttribute('data-group-id'),
        group.children[1].children.map(
          (row) => row.innerHTML.match(/data-list-id="([^"]+)"/)[1]
        ),
      ]);
    assert.deepEqual(items(years), [
      ['year', ['listYear', 'middle', 'last']],
      ['old', ['older']],
    ]);
    assert.deepEqual(items(collections), [
      ['collection', ['listCollection']],
      ['orphaned', ['missing', 'loose']],
    ]);
  });

  for (const [active, open] of [
    ['listYear', 'years'],
    ['listCollection', 'collections'],
  ]) {
    it(`expands only the startup group and its ${open} section`, () => {
      localStorage.setItem(
        'groupExpandState',
        JSON.stringify({ year: true, collection: true, other: true })
      );
      localStorage.setItem(
        'sidebarSectionExpanded:user-1',
        JSON.stringify({ years: true, collections: true })
      );
      localStorage.setItem('aotyRootExpanded:user-1', 'true');
      localStorage.setItem('communityRootExpanded:user-1', 'true');
      sidebar(
        { ...lists, listOther: { name: 'Other', groupId: 'other' } },
        { ...groups, other: { _id: 'other', name: 'Other' } }
      ).nav.updateListNav(active);
      assert.deepEqual(JSON.parse(localStorage.getItem('groupExpandState')), {
        year: open === 'years',
        collection: open === 'collections',
        other: false,
      });
      assert.deepEqual(
        JSON.parse(localStorage.getItem('sidebarSectionExpanded:user-1')),
        {
          years: open === 'years',
          collections: open === 'collections',
        }
      );
      assert.equal(localStorage.getItem('aotyRootExpanded:user-1'), 'false');
      assert.equal(
        localStorage.getItem('communityRootExpanded:user-1'),
        'false'
      );
    });
  }

  it('persists and restores the expanded state and keeps the hidden items inert', () => {
    const [years] = sidebar(lists, groups).render();
    const [wrapper, nested] = years.children[1].children[0].children;
    const header = wrapper.children[0];
    assert.match(header.innerHTML, /fa-calendar-alt/);
    assert.match(header.innerHTML, /fa-chevron-down/);
    header.onclick(new globalThis.Event('click'));
    assert.equal(header.getAttribute('aria-expanded'), 'false');
    assert.equal(nested.inert, true);
    const [restored] = sidebar(lists, groups).render();
    const [restoredWrapper, restoredList] =
      restored.children[1].children[0].children;
    const restoredButton = restoredWrapper.children[0];
    assert.match(restoredButton.innerHTML, /fa-chevron-right/);
    restoredButton.onclick(new globalThis.Event('click'));
    assert.equal(restoredButton.getAttribute('aria-expanded'), 'true');
    assert.equal(restoredList.inert, false);
    assert.equal(
      JSON.parse(localStorage.getItem('groupExpandState')).year,
      true
    );
  });

  it('escapes collection names and renders the folder icon', () => {
    const html = createListNav().createGroupHeaderHTML(
      '<script>alert(1)</script>',
      true,
      false
    );
    assert.doesNotMatch(html, /<script>/);
    assert.match(html, /sidebar-label">&lt;script&gt;/);
    assert.match(html, /fa-folder/);
  });

  it('caches the list IDs and clears the cache when the last list disappears', () => {
    sidebar(lists, groups).nav.updateListNav();
    assert.deepEqual(JSON.parse(localStorage.getItem('cachedListNames')), [
      'listYear',
      'listCollection',
    ]);
    sidebar({}, {}).nav.updateListNav();
    assert.deepEqual(JSON.parse(localStorage.getItem('cachedListNames')), []);
  });
});

describe('Sidebar lists and recommendations', () => {
  it('escapes list names in the row and both menu attributes', () => {
    const html = createListNav().createListButtonHTML(
      'list-1',
      'Rock "n" <img src=x onerror=alert(1)>',
      false,
      false,
      true
    );
    assert.doesNotMatch(html, /<img/);
    assert.match(html, /data-list-name="Rock &quot;n&quot; &lt;img/);
    assert.match(html, /data-list-menu-name="Rock &quot;n&quot; &lt;img/);
  });

  it('renders shared row styles, compact album counts and the mobile menu trigger', () => {
    const nav = createListNav({
      getCurrentList: () => null,
      getListMetadata: () => ({ name: 'Favorites', count: 42, isMain: true }),
    });
    for (const mobile of [false, true]) {
      const row = nav.createListButton('favorites', mobile);
      assert.match(row.innerHTML, /sidebar-list-btn sidebar-leaf/);
      assert.match(row.innerHTML, /sidebar-label">Favorites</);
      assert.match(row.innerHTML, /sidebar-count[^>]*>42</);
      assert.doesNotMatch(row.innerHTML, /Favorites \(42\)|fa-list|\bactive\b/);
      assert.match(row.innerHTML, /fa-star/);
      assert.equal(
        row.querySelector('[data-list-id]').dataset.mainList,
        'true'
      );
      if (mobile) {
        assert.match(row.innerHTML, /sidebar-menu-trigger/);
        assert.doesNotMatch(row.innerHTML, /py-2|py-2\.5/);
      } else assert.doesNotMatch(row.innerHTML, /data-list-menu-btn/);
    }
  });

  it('shows zero for a missing count and omits the star on regular lists', () => {
    const html = createListNav().createListButtonHTML(
      'list-1',
      'Empty List',
      false,
      false,
      false
    );
    assert.match(html, /sidebar-label">Empty List</);
    assert.match(html, /sidebar-count[^>]*>0</);
    assert.doesNotMatch(html, /fa-star/);
  });

  it('fills the thumbs-up on phones only, like the album rows', () => {
    const nav = createListNav();
    const icon = (mobile) =>
      nav
        .createRecommendationsButtonHTML(2024, false, mobile)
        .match(/<i class="([^"]*)"/)[1];
    assert.match(icon(true), /\bicon-filled\b/);
    assert.doesNotMatch(icon(false), /\bicon-filled\b/);
  });

  for (const mobile of [false, true]) {
    const view = mobile ? 'mobile' : 'desktop';
    for (const [name, current, year, active] of [
      ['the active list', 'one', null, true],
      ['another list', 'two', null, false],
      ['the current list from recommendations', 'one', 2024, false],
    ]) {
      it(`handles selecting ${name} on ${view}`, (t) => {
        const selectList = t.mock.fn();
        const toggleMobileLists = t.mock.fn();
        const nav = createListNav({
          getListMetadata: () => ({ name: 'List One' }),
          getCurrentList: () => current,
          getCurrentRecommendationsYear: () => year,
          selectList,
          toggleMobileLists,
        });
        const row = nav.createListButton('one', mobile);
        assert.equal(/\bactive\b/.test(row.innerHTML), active);
        row.querySelector('[data-list-id]').onclick();
        assert.deepEqual(
          selectList.mock.calls.map((call) => call.arguments),
          active ? [] : [['one']]
        );
        assert.equal(
          toggleMobileLists.mock.callCount(),
          mobile && !active ? 1 : 0
        );
      });
    }

    for (const year of [2023, 2024]) {
      it(`handles selecting 2024 recommendations from ${year} on ${view}`, (t) => {
        const selectRecommendations = t.mock.fn();
        const toggleMobileLists = t.mock.fn();
        const nav = createListNav({
          getCurrentRecommendationsYear: () => year,
          selectRecommendations,
          toggleMobileLists,
        });
        const row = nav.createRecommendationsButton(2024, mobile);
        row.querySelector('[data-recommendations-year]').onclick();
        assert.deepEqual(
          selectRecommendations.mock.calls.map((call) => call.arguments),
          year === 2024 ? [] : [[2024]]
        );
        assert.equal(
          toggleMobileLists.mock.callCount(),
          mobile && year !== 2024 ? 1 : 0
        );
      });
    }
  }
});
