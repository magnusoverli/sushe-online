const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

let view;
before(async () => {
  view = await import('../src/js/modules/add-album-modal-view.js');
});

describe('add album modal: list membership', () => {
  it('matches a release by its MusicBrainz id even when the names differ', () => {
    const membership = view.createListMembership([
      { album_id: 'rg-1', artist: 'Renamed', album: 'Edited title' },
    ]);
    assert.equal(
      membership.has({ id: 'rg-1', artist: 'Kari Bremnes', title: 'Spor' }),
      true
    );
  });

  it('matches manual entries by artist and title, ignoring case', () => {
    const membership = view.createListMembership([
      { album_id: 'manual-x', artist: 'Kari Bremnes', album: 'Spor' },
    ]);
    assert.equal(
      membership.has({ id: 'rg-9', artist: 'kari bremnes', title: 'SPOR' }),
      true
    );
    assert.equal(
      membership.has({
        id: 'rg-9',
        artist: 'Kari Bremnes',
        title: 'Blå krukke',
      }),
      false
    );
  });

  it('treats a missing or empty list as holding nothing', () => {
    for (const albums of [null, undefined, []]) {
      assert.equal(
        view
          .createListMembership(albums)
          .has({ id: 'a', artist: 'b', title: 'c' }),
        false
      );
    }
  });
});

describe('add album modal: type filter', () => {
  it('offers All plus each type present, with counts', () => {
    assert.deepEqual(view.typeFilterOptions(['Album', 'EP', 'Album']), [
      { value: 'all', label: 'All', count: 3 },
      { value: 'Album', label: 'Albums', count: 2 },
      { value: 'EP', label: 'EPs', count: 1 },
    ]);
  });

  it('offers nothing when there is only one type to show', () => {
    assert.deepEqual(view.typeFilterOptions(['Album', 'Album']), []);
    assert.deepEqual(view.typeFilterOptions([]), []);
  });

  it('marks only the active chip as pressed', () => {
    const html = view.typeFilterHTML(
      view.typeFilterOptions(['Album', 'EP']),
      'EP'
    );
    assert.match(html, /data-filter="EP" aria-pressed="true"/);
    assert.match(html, /data-filter="all" aria-pressed="false"/);
  });
});

describe('add album modal: rows', () => {
  const row = {
    title: 'Spor',
    artist: 'Kari Bremnes',
    year: '1991',
    type: 'Album',
    releaseGroupId: 'rg-1',
    index: 0,
  };

  it('shows the add affordance, or the in-list marker instead', () => {
    assert.match(view.albumRowHTML(row), /add-album-add/);
    const inList = view.albumRowHTML({ ...row, inList: true });
    assert.match(inList, /In list/);
    assert.doesNotMatch(inList, /add-album-add/);
  });

  it('tags releases from this year as new', () => {
    assert.match(view.albumRowHTML({ ...row, isNew: true }), /is-new">New</);
    assert.doesNotMatch(view.albumRowHTML(row), /is-new/);
  });

  it('keeps the lazy cover hooks until a cover is known', () => {
    assert.match(view.albumRowHTML(row), /data-release-group-id="rg-1"/);
    const withCover = view.albumRowHTML({
      ...row,
      coverUrl: 'https://img.test/a.jpg',
    });
    assert.match(withCover, /src="https:\/\/img.test\/a.jpg"/);
    assert.doesNotMatch(withCover, /is-loading/);
  });

  it('names rows for screen readers', () => {
    assert.equal(view.albumRowLabel(row), 'Add Spor, Kari Bremnes, 1991');
    assert.equal(
      view.albumRowLabel({ ...row, inList: true }),
      'Spor, Kari Bremnes, 1991. Already in this list'
    );
  });

  it('pluralises counts', () => {
    assert.equal(view.countLabel(1, 'artist'), '1 artist');
    assert.equal(view.countLabel(3, 'album'), '3 albums');
  });
});
