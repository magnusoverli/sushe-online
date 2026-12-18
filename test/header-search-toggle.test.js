/**
 * Gothic header search: the spyglass opens the field, an empty field
 * closes again on focus loss or Escape, and the markup sits with the
 * About / Settings buttons.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
  gothicHeaderComponent,
} = require('../templates/gothic-header-component');

const load = () => import('../src/js/modules/header-search-toggle.js');

function fakeDom() {
  const listeners = {};
  const classes = new Set();
  const attrs = {};
  const doc = { activeElement: null };
  const input = {
    id: 'albumSearchInput',
    value: '',
    focus: () => (doc.activeElement = input),
  };
  const toggle = {
    id: 'albumSearchToggle',
    setAttribute: (k, v) => (attrs[k] = v),
    focus: () => (doc.activeElement = toggle),
  };
  const container = {
    classList: {
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
      contains: (c) => classes.has(c),
    },
    contains: (el) => el === input || el === toggle,
  };
  const byId = {
    albumSearchContainer: container,
    albumSearchToggle: toggle,
    albumSearchInput: input,
  };
  Object.assign(doc, {
    getElementById: (id) => byId[id] || null,
    addEventListener: (type, fn) => (listeners[type] = fn),
  });
  const inside = (el) => ({
    ...el,
    closest: (sel) =>
      sel === '#albumSearchToggle'
        ? el === toggle
          ? el
          : null
        : sel === '#albumSearchContainer'
          ? container
          : null,
  });
  return { doc, listeners, input, toggle, attrs, inside };
}

describe('createHeaderSearchToggle', () => {
  const setup = async () => {
    const { createHeaderSearchToggle } = await load();
    const dom = fakeDom();
    const ctl = createHeaderSearchToggle({ doc: dom.doc, defer: (fn) => fn() });
    ctl.initialize();
    const click = (el) =>
      dom.listeners.click({ target: dom.inside(el), preventDefault() {} });
    return { ctl, click, ...dom };
  };

  it('opens on the spyglass and focuses the field', async () => {
    const { ctl, click, toggle, doc, input, attrs } = await setup();
    click(toggle);
    assert.ok(ctl.isOpen());
    assert.strictEqual(doc.activeElement, input);
    assert.strictEqual(attrs['aria-expanded'], 'true');
  });

  it('closes an empty field when focus leaves, keeps one with a query', async () => {
    const { ctl, click, toggle, doc, input, listeners, inside } = await setup();
    click(toggle);
    doc.activeElement = null;
    listeners.focusout({ target: inside(input) });
    assert.ok(!ctl.isOpen());

    click(toggle);
    input.value = 'grief';
    doc.activeElement = null;
    listeners.focusout({ target: inside(input) });
    assert.ok(ctl.isOpen());
  });

  it('collapses a populated field on a click outside the search', async () => {
    const { ctl, click, toggle, input, doc, listeners } = await setup();
    const results = { contains: (el) => el.id === 'resultRow' };
    const byId = doc.getElementById;
    doc.getElementById = (id) =>
      id === 'albumSearchResults' ? results : byId(id);
    const clickOn = (id) =>
      listeners.click({
        target: { id, closest: () => null },
        preventDefault() {},
      });

    click(toggle);
    input.value = 'grief';
    click(input);
    assert.ok(ctl.isOpen(), 'a click in the field keeps it open');
    clickOn('resultRow');
    assert.ok(ctl.isOpen(), 'a click in the results keeps it open');
    clickOn('albumContainer');
    assert.ok(!ctl.isOpen());
    assert.strictEqual(input.value, 'grief');
  });

  it('closes on Escape in an empty field and returns focus', async () => {
    const { ctl, click, toggle, doc, listeners, attrs } = await setup();
    click(toggle);
    listeners.keydown({ key: 'Escape', target: { id: 'albumSearchInput' } });
    assert.ok(!ctl.isOpen());
    assert.strictEqual(doc.activeElement, toggle);
    assert.strictEqual(attrs['aria-expanded'], 'false');
  });

  it('leaves Escape to the results panel when it handled it', async () => {
    const { ctl, click, toggle, listeners } = await setup();
    click(toggle);
    listeners.keydown({
      key: 'Escape',
      target: { id: 'albumSearchInput' },
      defaultPrevented: true,
    });
    assert.ok(ctl.isOpen());
  });

  it('does nothing on pages without the spyglass', async () => {
    const { createHeaderSearchToggle } = await load();
    const doc = { getElementById: () => null, addEventListener() {} };
    const ctl = createHeaderSearchToggle({ doc });
    ctl.open();
    assert.strictEqual(ctl.isOpen(), false);
  });
});

describe('gothic header search markup', () => {
  it('puts the spyglass first among the header actions', () => {
    const html = gothicHeaderComponent({}, 'home');
    const actions = html.slice(html.indexOf('g-header-actions'));
    assert.ok(
      actions.indexOf('id="albumSearchToggle"') <
        actions.indexOf('id="aboutButton"')
    );
    assert.ok(
      !html
        .slice(0, html.indexOf('g-header-actions'))
        .includes('albumSearchContainer')
    );
  });

  it('gives search, About and Settings the list head hexagon button', () => {
    const html = gothicHeaderComponent({}, 'home');
    for (const id of [
      'albumSearchToggle',
      'mobileAlbumSearchBtn',
      'aboutButton',
      'newSettingsButton',
    ]) {
      const tag = html.slice(html.lastIndexOf('<', html.indexOf(`id="${id}"`)));
      const button = tag.slice(0, tag.indexOf('</button>'));
      assert.match(button, /class="[^"]*g-btn g-btn-quiet g-btn-hex\b/, id);
      assert.match(button, /width="16" height="16"/, id);
    }
  });

  it('has no search on other pages', () => {
    assert.ok(
      !gothicHeaderComponent({}, 'aggregate').includes('albumSearchToggle')
    );
  });
});
