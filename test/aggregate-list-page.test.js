/**
 * Tests for the aggregate list page modules (src/js/aggregate-list/*).
 */
const { describe, it, mock } = require('node:test');
const assert = require('node:assert');

describe('aggregate list page', () => {
  describe('calculateRevealPhases', () => {
    let calculateRevealPhases;
    it('loads', async () => {
      ({ calculateRevealPhases } =
        await import('../src/js/aggregate-list/reveal-phases.js'));
    });

    const ranks = (n) => Array.from({ length: n }, (_, i) => ({ rank: i + 1 }));

    it('returns no phases for an empty list', () => {
      assert.deepStrictEqual(calculateRevealPhases([]), []);
    });

    it('reveals the top five individually, ending with #1', () => {
      const phases = calculateRevealPhases(ranks(5));
      assert.deepStrictEqual(
        phases.map((p) => p.label),
        ['Reveal #5', 'Reveal #4', 'Reveal #3', 'Reveal #2', 'Reveal #1!']
      );
      assert.deepStrictEqual(phases[4], {
        indices: [0],
        label: 'Reveal #1!',
        isBulk: false,
        rank: 1,
      });
    });

    it('batches ranks 6-40 in fives from the bottom up', () => {
      const phases = calculateRevealPhases(ranks(15));
      const bulk = phases.filter((p) => p.isBulk);
      assert.deepStrictEqual(
        bulk.map((p) => p.indices),
        [
          [14, 13, 12, 11, 10],
          [9, 8, 7, 6, 5],
        ]
      );
      assert.deepStrictEqual(
        bulk.map((p) => p.label),
        ['Begin Reveal', 'Continue...']
      );
    });

    it('batches ranks above 40 in twenties before the 6-40 batches', () => {
      const phases = calculateRevealPhases(ranks(45));
      const bulk = phases.filter((p) => p.isBulk);
      assert.deepStrictEqual(bulk[0].indices, [44, 43, 42, 41, 40]);
      assert.strictEqual(bulk[1].indices.length, 5);
      assert.strictEqual(bulk[1].indices[0], 39);
    });

    it('never splits a tie across bulk batches', () => {
      const albums = [1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9].map((rank) => ({
        rank,
      }));
      const bulk = calculateRevealPhases(albums).filter((p) => p.isBulk);
      // indices 10..6 make a batch of five; index 5 (rank 6) is left over
      assert.deepStrictEqual(bulk[0].indices, [10, 9, 8, 7, 6]);
      assert.deepStrictEqual(bulk[1].indices, [5]);

      const tied = [1, 2, 3, 4, 5, 6, 6, 7, 8, 9, 10].map((rank) => ({
        rank,
      }));
      const tiedBulk = calculateRevealPhases(tied).filter((p) => p.isBulk);
      // the fifth item (rank 6) ties with the next one up, which joins it
      assert.deepStrictEqual(
        tiedBulk.map((p) => p.indices),
        [[10, 9, 8, 7, 6, 5]]
      );
    });

    it('reveals albums sharing a top rank together', () => {
      const phases = calculateRevealPhases([{ rank: 1 }, { rank: 1 }]);
      assert.deepStrictEqual(phases, [
        { indices: [0, 1], label: 'Reveal #1!', isBulk: false, rank: 1 },
      ]);
    });
  });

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

    it('wraps reveal cards in a burnable overlay', () => {
      const html = cards.revealCardHtml(album);
      assert.ok(html.startsWith('<div class="reveal-card-wrapper"'));
      assert.ok(html.includes('<div class="burn-overlay" data-rank="2">'));
    });

    it('gives tied albums the same medal in normal and reveal mode', () => {
      const albums = [1, 2, 2].map((rank) => ({ ...album, rank }));
      const container = { innerHTML: '' };
      cards.renderAggregateList(container, { albums });
      const revealHtml = albums.map(cards.revealCardHtml).join('');
      for (const html of [container.innerHTML, revealHtml]) {
        assert.deepStrictEqual(
          html.match(/position-badge (gold|silver|bronze)/g),
          [
            'position-badge gold',
            'position-badge silver',
            'position-badge silver',
          ]
        );
      }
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
      await api.markSeen();

      const [statusUrl] = fetchImpl.mock.calls[0].arguments;
      const [seenUrl, seenOptions] = fetchImpl.mock.calls[1].arguments;
      assert.strictEqual(statusUrl, '/api/aggregate-list/2031/status');
      assert.strictEqual(seenUrl, '/api/aggregate-list/2031/mark-seen');
      assert.strictEqual(seenOptions.method, 'POST');
      assert.strictEqual(seenOptions.headers['X-CSRF-Token'], 'tok');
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
