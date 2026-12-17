/**
 * Gothic Precision chrome: the header, sidebar parts and footer player keep
 * every hook the shared scripts read, and the classic page stays classic.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert');
const templates = require('../templates.js');
const { gothicIcon, GOTHIC_ICON_NAMES } = require('../templates/gothic-icons');
const {
  gothicHeaderComponent,
} = require('../templates/gothic-header-component');
const {
  gothicPlayerComponent,
} = require('../templates/gothic-player-component');
const {
  gothicSidebarHead,
  gothicSidebarActions,
  gothicDrawerActions,
} = require('../templates/gothic-sidebar-parts');

const count = (html, id) =>
  (html.match(new RegExp(`id="${id}"`, 'g')) || []).length;

// IDs the shared scripts look up (spotify-player.js, album-search.js,
// app-startup-ui.js, list-crud.js, ...).
const SHARED_IDS = [
  'albumSearchInput',
  'albumSearchClear',
  'albumSearchOptionsBtn',
  'albumSearchContainer',
  'aboutButton',
  'newSettingsButton',
  'mobileCurrentListName',
  'mobileAlbumSearchBtn',
  'sidebarToggle',
  'createListBtn',
  'createCollectionBtn',
  'importBtn',
  'spotifyMiniplayer',
  'miniplayerNotConnected',
  'miniplayerPremiumRequired',
  'miniplayerInactive',
  'miniplayerActive',
  'miniplayerLoading',
  'miniplayerArt',
  'miniplayerTrack',
  'miniplayerArtist',
  'miniplayerProgress',
  'miniplayerTimeElapsed',
  'miniplayerTimeTotal',
  'miniplayerPrev',
  'miniplayerPlayPause',
  'miniplayerNext',
  'miniplayerMute',
  'miniplayerVolume',
  'miniplayerVolumeRow',
  'miniplayerDeviceBtn',
  'miniplayerDeviceDropdown',
  'miniplayerDeviceList',
  'miniplayerCurrentDevice',
  'miniplayerDeviceName',
  'tidalWidget',
  'listNav',
  'albumContainer',
  'addAlbumFAB',
];

describe('gothic icons', () => {
  it('draws every icon with currentColor and no hard-coded colour', () => {
    for (const name of GOTHIC_ICON_NAMES) {
      const svg = gothicIcon(name);
      assert.match(svg, /stroke="currentColor"/);
      assert.doesNotMatch(svg, /#[0-9a-f]{3,6}/i);
    }
  });

  it('refuses unknown icons', () => {
    assert.throws(() => gothicIcon('nope'), /Unknown gothic icon/);
  });
});

describe('gothic app page', () => {
  const gothic = templates.spotifyTemplate({
    username: 'a',
    uiVariant: 'gothic',
  });
  const classic = templates.spotifyTemplate({ username: 'a' });

  it('renders every shared hook exactly once', () => {
    for (const id of SHARED_IDS) {
      assert.strictEqual(count(gothic, id), 1, `#${id} in gothic page`);
      assert.strictEqual(count(classic, id), 1, `#${id} in classic page`);
    }
  });

  it('moves the player out of the sidebar into a footer', () => {
    const sidebar = gothic.slice(
      gothic.indexOf('id="sidebar"'),
      gothic.indexOf('</aside>')
    );
    assert.ok(!sidebar.includes('id="spotifyMiniplayer"'));
    assert.match(gothic, /<footer id="spotifyMiniplayer" class="g-player/);
  });

  it('keeps the icon <i> the player script swaps', () => {
    const player = gothicPlayerComponent();
    assert.match(
      player,
      /id="miniplayerPlayPause"[^>]*>\s*<i class="fas fa-play/
    );
    assert.match(
      player,
      /id="miniplayerMute"[^>]*>\s*<i class="fas fa-volume-up/
    );
  });

  it('uses the gothic header, logo and sidebar parts', () => {
    assert.match(gothic, /class="g-header /);
    assert.ok(gothic.includes('S·U·S·H·E'));
    assert.ok(gothic.includes('g-sidebar-actions'));
    assert.ok(gothic.includes('class="g-spine"'));
  });

  it('draws the hexagonal seal in the Add album button', () => {
    const fab = (html) =>
      html.slice(
        html.indexOf('id="addAlbumFAB"'),
        html.indexOf('</button>', html.indexOf('id="addAlbumFAB"'))
      );
    assert.match(fab(gothic), /<svg class="g-add-seal"/);
    assert.doesNotMatch(fab(gothic), /fa-plus/);
    assert.match(fab(classic), /<i class="fas fa-plus/);
    assert.doesNotMatch(fab(classic), /g-add-seal/);
  });

  it('leaves the classic page free of gothic chrome', () => {
    assert.ok(!classic.includes('g-header'));
    assert.ok(!classic.includes('g-player'));
    assert.ok(!classic.includes('g-sidebar'));
    assert.ok(!classic.includes('S·U·S·H·E'));
  });

  it('shows the back link instead of the list controls off the list page', () => {
    const header = gothicHeaderComponent({}, 'aggregate');
    assert.ok(!header.includes('id="albumSearchInput"'));
    assert.match(header, /<a href="\/" class="lg:hidden/);
  });
});

describe('Gothic Precision AOTY page', () => {
  const page = (uiVariant) =>
    templates.aggregateListTemplate({ username: 'test', uiVariant }, 2025);

  it('opts in with the user setting', () => {
    const gothic = page('gothic');
    assert.match(gothic, /<html lang="en" data-ui="gothic">/);
    assert.ok(gothic.includes('/styles/gothic'));
    assert.match(gothic, /class="g-header /);
    assert.ok(gothic.includes('g-aoty-rule'));
    assert.ok(gothic.includes('id="aggregateListContent"'));
  });

  it('stays classic otherwise', () => {
    for (const html of [page('classic'), page(undefined)]) {
      assert.match(html, /<html lang="en">/);
      assert.ok(!html.includes('/styles/gothic'));
      assert.ok(!html.includes('g-header'));
      assert.ok(!html.includes('g-aoty'));
    }
  });
});

describe('Gothic Precision mobile chrome', () => {
  const gothic = templates.spotifyTemplate({
    username: 'u',
    uiVariant: 'gothic',
  });
  const classic = templates.spotifyTemplate({
    username: 'u',
    uiVariant: 'classic',
  });

  it('puts the logo over the list name in the mobile header', () => {
    assert.match(gothic, /class="g-mobile-title lg:hidden"/);
    assert.strictEqual(count(gothic, 'mobileCurrentListName'), 1);
  });

  it('keeps the drawer actions and close button in both looks', () => {
    for (const html of [gothic, classic]) {
      for (const action of [
        'create-list',
        'create-collection',
        'import-list',
      ]) {
        assert.ok(
          html.includes(`data-app-action="${action}" data-close-mobile-menu`)
        );
      }
      assert.ok(html.includes('aria-label="Close menu"'));
    }
    assert.ok(gothic.includes('g-drawer-actions'));
    assert.ok(!classic.includes('g-drawer'));
  });

  it('keeps the sidebar head to the collapse button', () => {
    const head = gothicSidebarHead();
    assert.ok(head.includes('id="sidebarToggle"'));
    assert.ok(!head.includes('>Lists<'));
  });

  it('labels Create list and leaves Collection and Import as icon buttons', () => {
    const iconOnly = (html, attr) => {
      const button = html.match(
        new RegExp(`<button[^>]*${attr}[^>]*>([\\s\\S]*?)</button>`)
      );
      assert.ok(button, attr);
      assert.match(button[0], /aria-label="[^"]+"/);
      assert.ok(!button[1].includes('<span'), `${attr} has no visible label`);
    };
    const desktop = gothicSidebarActions();
    assert.match(desktop, /id="createListBtn"[\s\S]*?>Create list</);
    iconOnly(desktop, 'id="createCollectionBtn"');
    iconOnly(desktop, 'id="importBtn"');

    const drawer = gothicDrawerActions();
    assert.match(
      drawer,
      /data-app-action="create-list"[\s\S]*?<span>New list</
    );
    iconOnly(drawer, 'data-app-action="create-collection"');
    iconOnly(drawer, 'data-app-action="import-list"');
  });
});
