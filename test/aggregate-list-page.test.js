/**
 * Tests for the aggregate list page modules (src/js/aggregate-list/*).
 */
const { describe, it, mock } = require('node:test');
const assert = require('node:assert');

describe('aggregate list page', () => {
  describe('cards', () => {
    let cards;
    it('loads', async () => {
      cards = await import('../src/js/aggregate-list/cards.js');
    });

    const album = {
      rank: 2,
      album: 'Album <b>',
      artist: 'Artist & Co',
      coverImage: '/api/albums/1/cover?size=thumb&v=1',
      totalPoints: 42,
      averagePosition: 2.4,
      voters: [{ username: '<script>', position: 3 }],
    };

    it('formats ordinal positions', () => {
      assert.deepStrictEqual(
        [1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(cards.formatPosition),
        [
          '1st',
          '2nd',
          '3rd',
          '4th',
          '11th',
          '12th',
          '13th',
          '21st',
          '22nd',
          '101st',
        ]
      );
    });

    it('maps the podium to medal classes', () => {
      assert.deepStrictEqual([1, 2, 3, 4].map(cards.medalClass), [
        'gold',
        'silver',
        'bronze',
        '',
      ]);
    });

    it('escapes album text, voters and the cover URL', () => {
      const html = cards.albumCardHtml(album);
      assert.ok(html.includes('Album &lt;b&gt;'));
      assert.ok(html.includes('Artist &amp; Co'));
      assert.ok(html.includes('&lt;script&gt;'));
      assert.ok(html.includes('src="/api/albums/1/cover?size=thumb&amp;v=1"'));
      assert.ok(html.includes('position-badge silver'));
      assert.ok(html.includes('avg 2nd'));
    });

    it('only fades cards in when a delay is given', () => {
      assert.ok(!cards.albumCardHtml(album).includes('animate-fade-in'));
      const faded = cards.albumCardHtml(album, { fadeInDelayMs: 50 });
      assert.ok(
        faded.includes(
          'p-3 animate-fade-in" data-rank="2" style="animation-delay: 50ms; opacity: 0;"'
        )
      );
    });

    it('gives tied albums the same medal', () => {
      const albums = [1, 2, 2].map((rank) => ({ ...album, rank }));
      const container = { innerHTML: '' };
      cards.renderAggregateList(container, { albums });
      assert.deepStrictEqual(
        container.innerHTML.match(/position-badge (gold|silver|bronze)/g),
        [
          'position-badge gold',
          'position-badge silver',
          'position-badge silver',
        ]
      );
    });
  });

  describe('placeholderRanks', () => {
    let placeholderRanks;
    it('loads', async () => {
      ({ placeholderRanks } =
        await import('../src/js/aggregate-list/pending.js'));
    });

    it('follows the rank distribution, repeating tied ranks', () => {
      assert.deepStrictEqual(
        placeholderRanks(4, { 3: 1, 1: 2, 2: 1 }),
        [1, 1, 2, 3]
      );
    });

    it('falls back to sequential ranks without a distribution', () => {
      assert.deepStrictEqual(placeholderRanks(3, {}), [1, 2, 3]);
    });

    it('returns nothing when no albums were submitted', () => {
      assert.deepStrictEqual(placeholderRanks(0, { 1: 1 }), []);
    });
  });

  describe('createAggregateListApi', () => {
    it('calls the year endpoints with the CSRF header', async () => {
      const { createAggregateListApi } =
        await import('../src/js/aggregate-list/api.js');
      const fetchImpl = mock.fn(async () => ({
        ok: true,
        json: async () => ({ ok: 1 }),
      }));
      const api = createAggregateListApi({
        year: 2031,
        csrfToken: 'tok',
        fetchImpl,
      });

      await api.getStatus();
      await api.getList();

      const [statusUrl, statusOptions] = fetchImpl.mock.calls[0].arguments;
      const [listUrl] = fetchImpl.mock.calls[1].arguments;
      assert.strictEqual(statusUrl, '/api/aggregate-list/2031/status');
      assert.strictEqual(listUrl, '/api/aggregate-list/2031');
      assert.strictEqual(statusOptions.headers['X-CSRF-Token'], 'tok');
    });

    it('throws the server error message on failure', async () => {
      const { createAggregateListApi } =
        await import('../src/js/aggregate-list/api.js');
      const api = createAggregateListApi({
        year: 2031,
        csrfToken: '',
        fetchImpl: async () => ({
          ok: false,
          json: async () => ({ error: 'Nope' }),
        }),
      });
      await assert.rejects(api.getList(), /Nope/);
    });
  });
});
