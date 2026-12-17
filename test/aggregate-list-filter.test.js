/**
 * Tests for the AOTY contributor filter: client-side re-scoring and the
 * Gothic row markup it re-renders.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert');

const voter = (username, position, points) => ({ username, position, points });

const albums = [
  {
    albumId: 'a',
    album: 'A',
    artist: 'X',
    rank: 1,
    totalPoints: 114,
    averagePosition: 1.5,
    voters: [voter('ola', 1, 60), voter('kari', 2, 54)],
  },
  {
    albumId: 'b',
    album: 'B',
    artist: 'Y',
    rank: 2,
    totalPoints: 107,
    averagePosition: 2,
    voters: [voter('Bjørn', 1, 60), voter('kari', 4, 46), voter('ola', 40, 1)],
  },
  {
    albumId: 'c',
    album: 'C',
    artist: 'Z',
    rank: 3,
    totalPoints: 54,
    averagePosition: 2,
    voters: [voter('ola', 2, 54)],
  },
];

describe('aggregate list contributor filter', () => {
  let rescore;
  let filter;
  let cards;
  it('loads', async () => {
    rescore = await import('../src/js/aggregate-list/rescore.js');
    filter = await import('../src/js/aggregate-list/contributor-filter.js');
    cards = await import('../src/js/aggregate-list/cards.js');
  });

  it('lists contributors once, sorted case-insensitively', () => {
    assert.deepStrictEqual(rescore.contributorNames(albums), [
      'Bjørn',
      'kari',
      'ola',
    ]);
  });

  it('only re-scores when every voter carries points', () => {
    assert.strictEqual(rescore.canRescore(albums), true);
    const legacy = [{ voters: [{ username: 'ola', position: 1 }] }];
    assert.strictEqual(rescore.canRescore(legacy), false);
  });

  it('keeps the official order when nobody is excluded', () => {
    const ranked = rescore.rescoreAlbums(albums, new Set());
    assert.deepStrictEqual(
      ranked.map((a) => [a.album, a.rank, a.totalPoints]),
      [
        ['A', 1, 114],
        ['B', 2, 107],
        ['C', 3, 54],
      ]
    );
  });

  it('re-ranks without an excluded contributor and drops empty albums', () => {
    const ranked = rescore.rescoreAlbums(albums, new Set(['ola']));
    assert.deepStrictEqual(
      ranked.map((a) => [a.album, a.rank, a.totalPoints, a.voterCount]),
      [
        ['B', 1, 106, 2],
        ['A', 2, 54, 1],
      ]
    );
    // Cards keep everyone who voted, counted or not.
    assert.deepStrictEqual(
      ranked[0].voters.map((v) => v.username),
      ['Bjørn', 'kari', 'ola']
    );
    assert.strictEqual(ranked[0].averagePosition, 2.5);
    assert.strictEqual(albums[1].voters.length, 3, 'input is not mutated');
  });

  it('breaks ties on the highest position and shares tied ranks', () => {
    const tied = [
      { albumId: 'p', voters: [voter('a', 3, 50)] },
      { albumId: 'q', voters: [voter('b', 2, 54), voter('c', 40, 1)] },
      { albumId: 'r', voters: [voter('d', 2, 54)] },
      { albumId: 's', voters: [voter('e', 2, 54), voter('f', 40, 1)] },
    ];
    const ranked = rescore.rescoreAlbums(tied, new Set(['c', 'f']));
    assert.deepStrictEqual(
      ranked.map((a) => [a.albumId, a.rank]),
      [
        ['q', 1],
        ['r', 1],
        ['s', 1],
        ['p', 4],
      ]
    );
  });

  it('describes the counted lists', () => {
    assert.strictEqual(
      filter.statusText(7, 7),
      'All 7 lists · official result'
    );
    assert.strictEqual(filter.statusText(5, 7), '5 of 7 lists · unofficial');
  });

  it('reads excluded contributors from the URL, ignoring unknown names', () => {
    const excluded = filter.excludedFromUrl('?without=ola,nobody', [
      'kari',
      'ola',
    ]);
    assert.deepStrictEqual([...excluded], ['ola']);
    assert.strictEqual(filter.excludedFromUrl('', ['ola']).size, 0);
  });

  it('renders Gothic rows with escaped text, a movement mark and podium class', () => {
    const album = { ...albums[1], album: '<b>', rank: 1 };
    const html = cards.gothicRowInnerHtml(album, { delta: 2 });
    assert.ok(html.includes('&lt;b&gt;'));
    assert.ok(html.includes('aria-label="Up 2">▲2'));
    assert.ok(html.includes('3 lists'));
    assert.ok(
      cards.gothicRowInnerHtml({ ...album, voterCount: 2 }).includes('2 lists'),
      'the list count follows the counted voters'
    );
    assert.ok(cards.gothicRowInnerHtml(album, { delta: -1 }).includes('▼1'));
    assert.ok(
      cards
        .gothicRowInnerHtml(album)
        .includes('<span class="agg-delta"></span>')
    );
    assert.strictEqual(
      cards.gothicRowClass(album),
      'album-card agg-row agg-podium'
    );
    assert.strictEqual(cards.gothicRowClass({ rank: 4 }), 'album-card agg-row');
  });

  it('keys albums by id, else by artist and title', () => {
    assert.strictEqual(cards.albumKey({ albumId: 'x' }), 'id:x');
    assert.strictEqual(cards.albumKey({ artist: 'A', album: 'B' }), 'A::B');
  });

  it('picks the Gothic card when asked', () => {
    const html = cards.albumCardHtml(albums[0], { gothic: true });
    assert.ok(html.startsWith('<div class="album-card agg-row agg-podium"'));
    assert.ok(html.includes('data-key="id:a"'));
    assert.ok(!cards.albumCardHtml(albums[0]).includes('agg-row'));
  });
});
