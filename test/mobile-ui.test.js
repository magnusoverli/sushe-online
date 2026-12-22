const { before, describe, it } = require('node:test');
const assert = require('node:assert/strict');

let createMobileUI;
let createMobileAlbumActions;
before(async () => {
  ({ createMobileUI } = await import('../src/js/modules/mobile-ui.js'));
  ({ createMobileAlbumActions } =
    await import('../src/js/modules/mobile-ui/album-actions.js'));
});

describe('Mobile UI', () => {
  describe('cover updates', () => {
    it('applies complete full and thumbnail metadata', async () => {
      const { applyCoverUpdate } = await import('../src/js/utils/album-api.js');
      const result = applyCoverUpdate(
        {
          album_id: 'album-1',
          cover_image: 'temporary-base64',
          cover_thumb_url: '/old-thumb',
        },
        {
          cover_image_url: '/new-full',
          cover_thumb_url: '/new-thumb',
          cover_image_updated_at: '2026-08-12T10:00:00.000Z',
          cover_thumbnail_updated_at: '2026-08-12T10:00:01.000Z',
          cover_image_format: 'JPEG',
          cover_thumbnail_format: 'JPEG',
        }
      );

      assert.strictEqual(result.cover_image_url, '/new-full');
      assert.strictEqual(result.cover_thumb_url, '/new-thumb');
      assert.strictEqual(
        result.cover_thumbnail_updated_at,
        '2026-08-12T10:00:01.000Z'
      );
      assert.strictEqual(result.cover_thumbnail_format, 'JPEG');
      assert.ok(!Object.hasOwn(result, 'cover_image'));
    });
  });

  it('resolves an album by identity after reordering and stops finding it after removal', () => {
    const first = { artist: 'Artist A', album: 'Album 1' };
    const second = {
      artist: "Test's Artist & Co.",
      album: 'Test Album: Part 2',
      release_date: '2021-06-15',
    };
    const albums = [first, second];
    const ui = createMobileUI({
      getCurrentList: () => 'owned',
      getListData: (id) => (id === 'owned' ? albums : null),
    });
    const identity = "test's artist & co.::test album: part 2::2021-06-15";

    assert.deepEqual(ui.findAlbumByIdentity(identity), {
      album: second,
      index: 1,
    });
    assert.deepEqual(ui.findAlbumByIdentity('artist a::album 1::'), {
      album: first,
      index: 0,
    });
    albums.reverse();
    assert.equal(ui.findAlbumByIdentity(identity).index, 0);
    albums.shift();
    assert.equal(ui.findAlbumByIdentity(identity), null);
  });

  it('marks only the picked track in the mobile sheet and accepts empty picks', async () => {
    const { renderTrackPicker } =
      await import('../src/js/modules/track-picker/track-picker-view.js');
    const render = (primary) =>
      renderTrackPicker({
        variant: 'sheet',
        status: 'ready',
        artist: 'Artist',
        album: 'Album',
        rows: [
          { title: 'First', number: '1' },
          { title: 'Second', number: '2' },
        ],
        picks: { primary, secondary: '' },
      });
    const html = render('Second');
    assert.match(html, /aria-pressed="false" aria-label="First as I"/);
    assert.match(html, /aria-pressed="true" aria-label="Second as I"/);
    for (const empty of ['', null]) {
      assert.doesNotMatch(render(empty), /aria-pressed="true"/);
    }
  });

  it('keeps the edit form open until both the artist and album are nonblank', async (t) => {
    const { form, modal } = mountEditor(t);
    const showToast = t.mock.fn();
    const apiCall = t.mock.fn();
    const album = {
      _id: 'item',
      album_id: 'album',
      artist: 'Artist',
      album: 'Title',
    };
    const ui = createMobileUI({
      getCurrentList: () => 'owned',
      getListData: () => [album],
      getAvailableCountries: () => [],
      getAvailableGenres: () => [],
      displayAlbums() {},
      showToast,
      apiCall,
    });
    ui.showMobileEditForm(0);
    for (const [artist, title] of [
      ['', 'Title'],
      ['Artist', '   '],
    ]) {
      form.editArtist.value = artist;
      form.editAlbum.value = title;
      await form.mobileEditSaveBtn.onclick();
      assert.deepEqual(showToast.mock.calls.at(-1).arguments, [
        'Artist and Album are required',
        'error',
      ]);
      assert.equal(apiCall.mock.callCount(), 0);
      assert.equal(modal.remove.mock.callCount(), 0);
    }

    form.editAlbum.value = ' Title ';
    await form.mobileEditSaveBtn.onclick();
    assert.equal(modal.remove.mock.callCount(), 1);
    assert.deepEqual(showToast.mock.calls.at(-1).arguments, [
      'Album updated successfully',
    ]);
    assert.equal(
      apiCall.mock.callCount(),
      0,
      'trimming leaves the title unchanged'
    );
  });
});

function mountEditor(t) {
  const fields = {};
  for (const name of [
    'editArtist',
    'editAlbum',
    'editReleaseDate',
    'editCountry',
    'editGenre1',
    'editGenre2',
    'editComments',
    'editComments2',
    'mobileEditSaveBtn',
  ])
    fields[name] = { value: '' };
  const modal = Object.assign(new globalThis.EventTarget(), {
    classList: { add() {}, remove() {} },
    setAttribute() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    remove: t.mock.fn(),
  });
  const doc = Object.assign(new globalThis.EventTarget(), {
    body: { style: {}, appendChild() {} },
    createElement: () => ({ content: { firstElementChild: modal } }),
    getElementById: (id) => fields[id] || null,
    querySelectorAll: () => [],
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  global.document = doc;
  global.window = { scrollTo() {} };
  t.after(() => {
    delete global.document;
    delete global.window;
  });
  return { form: fields, modal };
}

function albumMenu(t, overrides = {}) {
  const handlers = new Map();
  const runAlbumAction = t.mock.fn();
  const createActionSheet = t.mock.fn(({ contentHtml }) => ({
    sheet: {
      querySelector(selector) {
        if (!contentHtml.includes(selector.slice(1, -1))) return null;
        return {
          classList: { toggle() {} },
          removeAttribute() {},
          addEventListener(type, handler) {
            if (type === 'click') handlers.set(selector, handler);
          },
        };
      },
    },
    close() {},
  }));
  const { showMobileAlbumMenu } = createMobileAlbumActions({
    getCurrentList: () => 'owned',
    getListData: () => [{ artist: 'Artist', album: 'Title' }],
    getListMetadata: () => ({ year: 2025 }),
    createActionSheet,
    runAlbumAction,
    ...overrides,
  });
  return { showMobileAlbumMenu, createActionSheet, handlers, runAlbumAction };
}

describe('Mobile album menu', () => {
  it('rejects invalid and missing albums before opening the action sheet', (t) => {
    t.mock.method(console, 'error', () => {});
    const { showMobileAlbumMenu, createActionSheet } = albumMenu(t, {
      getListData: () => [null, { artist: 'Artist', album: 'Found' }],
    });
    for (const index of [-1, 2, NaN, 0]) showMobileAlbumMenu(index);
    assert.equal(createActionSheet.mock.callCount(), 0);
    showMobileAlbumMenu(1);
    assert.equal(createActionSheet.mock.callCount(), 1);
    assert.match(
      createActionSheet.mock.calls[0].arguments[0].contentHtml,
      /Found/
    );
  });

  for (const [name, metadata, viewing, visible] of [
    ['year list', { year: 2025 }, false, true],
    ['collection', { year: null }, false, false],
    ['missing year', {}, false, false],
    ['missing metadata', null, false, false],
    ['recommendations view', { year: 2025 }, true, false],
    ['unspecified view', { year: 2025 }, undefined, true],
    ['year zero', { year: 0 }, false, true],
  ]) {
    it(`${visible ? 'shows' : 'hides'} Recommend for ${name}`, (t) => {
      const {
        showMobileAlbumMenu,
        createActionSheet,
        handlers,
        runAlbumAction,
      } = albumMenu(t, {
        getListMetadata: () => metadata,
        isViewingRecommendations:
          viewing === undefined ? undefined : () => viewing,
      });
      showMobileAlbumMenu(0);
      const html = createActionSheet.mock.calls[0].arguments[0].contentHtml;
      assert.equal(html.includes('data-action="recommend"'), visible);
      if (visible) {
        handlers.get('[data-action="recommend"]')(
          new globalThis.Event('click')
        );
        assert.deepEqual(runAlbumAction.mock.calls[0].arguments, [
          'recommend',
          { index: 0, albumId: 'artist::title::' },
        ]);
      }
    });
  }
});
