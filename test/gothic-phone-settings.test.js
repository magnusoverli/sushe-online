/**
 * Gothic Precision on phones: the drill-down settings drawer and the
 * installed iOS app's status bar.
 */

const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const loadNav = () => import('../src/js/modules/settings-drawer/phone-nav.js');
const STEEL_BLUE = '#86b5e9';

describe('accentName', () => {
  it('names a suggested swatch, case-insensitively', async () => {
    const { accentName } = await loadNav();
    assert.strictEqual(accentName(STEEL_BLUE.toUpperCase()), 'Steel blue');
  });

  it('falls back for other colours', async () => {
    const { accentName } = await loadNav();
    assert.strictEqual(accentName('#123456'), 'Custom accent');
    assert.strictEqual(accentName(undefined), 'Custom accent');
  });
});

describe('getSectionSummaries', () => {
  it('summarises role, services and accent', async () => {
    const { getSectionSummaries } = await loadNav();
    const s = getSectionSummaries(
      { username: 'magnus', role: 'admin', spotifyAuth: {}, tidalAuth: null },
      { accent: '#87d1cb' }
    );
    assert.strictEqual(s.account, 'magnus · Administrator');
    assert.strictEqual(s.integrations, 'Spotify connected · Tidal off');
    assert.strictEqual(s.visual, 'Gothic Precision · Frost');
  });

  it('copes with an empty user', async () => {
    const { getSectionSummaries } = await loadNav();
    const s = getSectionSummaries();
    assert.strictEqual(s.account, 'Member');
    assert.strictEqual(s.visual, 'Gothic Precision');
  });
});

describe('renderSectionListHtml', () => {
  it('renders one escaped row per section and the log out link', async () => {
    const { renderSectionListHtml } = await loadNav();
    const html = renderSectionListHtml(
      [
        { id: 'account', label: 'Account' },
        { id: 'visual', label: 'Look <&> feel' },
      ],
      { account: 'a <b>', visual: 'v' }
    );
    assert.strictEqual(html.match(/data-settings-section=/g).length, 2);
    assert.match(html, /data-settings-section="visual"/);
    assert.match(html, /Look &lt;&amp;&gt; feel/);
    assert.match(html, /a &lt;b&gt;/);
    assert.match(html, /g-settings-home-foot/);
  });
});

/** Just enough DOM for the controller. */
function fakeDom() {
  const make = (tag) => {
    const el = {
      tagName: tag,
      id: '',
      className: '',
      innerHTML: '',
      textContent: '',
      dataset: {},
      children: [],
      listeners: {},
      attrs: {},
      classes: new Set(),
      classList: {
        add: (c) => el.classes.add(c),
        remove: (...cs) => cs.forEach((c) => el.classes.delete(c)),
        contains: (c) => el.classes.has(c),
      },
      setAttribute: (k, v) => (el.attrs[k] = v),
      addEventListener: (type, fn) => (el.listeners[type] = fn),
      prepend: (child) => el.children.unshift(child),
      querySelector: (sel) => el.lookup[sel] || find(el, sel),
      lookup: {},
    };
    return el;
  };
  const find = (root, sel) => {
    const id = sel.startsWith('#') ? sel.slice(1) : null;
    for (const child of root.children) {
      if (id && child.id === id) return child;
      const hit = find(child, sel);
      if (hit) return hit;
    }
    return null;
  };
  const drawer = make('div');
  const content = make('div');
  const header = make('div');
  const title = make('h2');
  title.textContent = 'Settings';
  drawer.children.push(header, content);
  drawer.lookup = {
    '.settings-drawer-content': content,
    '.settings-drawer-header': header,
    '.settings-drawer-title': title,
  };
  const navItem = (id, label) => {
    const b = make('button');
    b.dataset.category = id;
    b.textContent = ` ${label} `;
    return b;
  };
  const doc = {
    createElement: make,
    getElementById: (id) => (id === 'settingsDrawer' ? drawer : null),
    querySelectorAll: () => [
      navItem('account', 'Account'),
      navItem('visual', 'Visual'),
    ],
    documentElement: {
      style: { getPropertyValue: () => ` ${STEEL_BLUE} ` },
    },
  };
  return { doc, drawer, content, header, title };
}

describe('createSettingsPhoneNav', () => {
  const setup = async (initial = true) => {
    const { createSettingsPhoneNav } = await loadNav();
    const dom = fakeDom();
    const opened = [];
    const state = { active: initial };
    const nav = createSettingsPhoneNav({
      doc: dom.doc,
      isActive: () => state.active,
      getCurrentUser: () => ({ username: 'u' }),
      openCategory: (id) => opened.push(id),
    });
    return { nav, opened, state, ...dom };
  };

  it('does nothing outside Gothic on a phone', async () => {
    const { nav, content, drawer } = await setup(false);
    nav.showHome();
    assert.strictEqual(content.children.length, 0);
    assert.ok(!drawer.classes.has('g-settings-at-home'));
  });

  it('opens on the section list with summaries', async () => {
    const { nav, content, header, drawer, title } = await setup();
    nav.showHome();
    const home = content.children[0];
    assert.strictEqual(home.id, 'settingsHome');
    assert.match(home.innerHTML, /data-settings-section="account"/);
    assert.match(home.innerHTML, /Steel blue/);
    assert.strictEqual(header.children[0].className, 'g-settings-back');
    assert.ok(drawer.classes.has('g-settings-at-home'));
    assert.strictEqual(title.textContent, 'Settings');
    assert.strictEqual(nav.isInSection(), false);
  });

  it('adds its chrome only once', async () => {
    const { nav, content, header } = await setup();
    nav.showHome();
    nav.showHome();
    assert.strictEqual(content.children.length, 1);
    assert.strictEqual(header.children.length, 1);
  });

  it('drills into a tapped section and back', async () => {
    const { nav, content, header, drawer, title, opened } = await setup();
    nav.showHome();
    content.children[0].listeners.click({
      target: { closest: () => ({ dataset: { settingsSection: 'visual' } }) },
    });
    assert.deepStrictEqual(opened, ['visual']);
    assert.strictEqual(title.textContent, 'Visual');
    assert.ok(drawer.classes.has('g-settings-in-section'));
    assert.strictEqual(nav.isInSection(), true);

    header.children[0].listeners.click();
    assert.ok(drawer.classes.has('g-settings-at-home'));
    assert.strictEqual(title.textContent, 'Settings');
  });

  it('drops the drill-down once the viewport widens', async () => {
    const { nav, drawer, title, state } = await setup();
    nav.showHome();
    nav.openSection('visual');
    state.active = false;
    nav.showHome();
    assert.ok(!drawer.classes.has('g-settings-in-section'));
    assert.ok(!drawer.classes.has('g-settings-at-home'));
    assert.strictEqual(title.textContent, 'Settings');
  });

  it('follows the breakpoint while the drawer is open', async () => {
    const { nav, drawer, title, state, content } = await setup();
    drawer.classes.add('open');
    nav.showHome();
    nav.openSection('visual');
    state.active = false;
    nav.syncToViewport();
    assert.ok(!drawer.classes.has('g-settings-in-section'));
    assert.strictEqual(title.textContent, 'Settings');
    state.active = true;
    nav.syncToViewport();
    assert.ok(drawer.classes.has('g-settings-at-home'));
    assert.match(content.children[0].innerHTML, /data-settings-section/);
  });

  it('ignores unknown sections', async () => {
    const { nav, opened } = await setup();
    nav.openSection('nope');
    assert.deepStrictEqual(opened, []);
  });
});

describe('installed iOS app status bar', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

  it('leaves the status bar to iOS', () => {
    // black / black-translucent let the page run under the status bar, so
    // iOS 26 blurs the top of the header; "default" paints it black. With no
    // tag, iOS fills the bar with the colour of the fixed strip at the top.
    for (const view of [
      'views/layout.ejs',
      'views/layout-gothic.ejs',
      'views/spotify-page.ejs',
    ]) {
      assert.doesNotMatch(
        read(view),
        /apple-mobile-web-app-status-bar-style/,
        view
      );
    }
  });

  it('tints the status bar with the Gothic ground colour', () => {
    assert.match(
      read('src/styles/gothic/app-shell.css'),
      /html\[data-ui='gothic'\] \.ios-status-bar-edge \{\s*background-color: var\(--g-ground\);/
    );
  });

  it('gives iOS a square, opaque touch icon', () => {
    for (const view of [
      'views/layout.ejs',
      'views/layout-gothic.ejs',
      'views/spotify-page.ejs',
      'views/aggregate-list-page.ejs',
    ]) {
      assert.match(
        read(view),
        /<link rel="apple-touch-icon" href="<%= asset\('\/icons\/ios\/180\.png'\) %>">/,
        view
      );
    }
    // PNG header: width and height at bytes 16-23, colour type at 25
    // (2 = RGB, no alpha, so iOS has nothing to letterbox).
    const png = fs.readFileSync(
      path.join(__dirname, '..', 'public/icons/ios/180.png')
    );
    assert.strictEqual(png.readUInt32BE(16), 180);
    assert.strictEqual(png.readUInt32BE(20), 180);
    assert.strictEqual(png[25], 2);
  });
});
