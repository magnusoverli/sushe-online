const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

let query;
before(async () => {
  query = await import('../src/js/utils/musicbrainz-query.js');
});

const luceneOf = (endpoint) =>
  new URL(endpoint, 'https://musicbrainz.org/ws/2/').searchParams.get('query');

describe('MusicBrainz query builders', () => {
  it('escapes Lucene syntax so band names are matched literally', () => {
    assert.equal(query.escapeLuceneText('AC/DC'), 'AC\\/DC');
    assert.equal(query.escapeLuceneText('Sunn O)))'), 'Sunn O\\)\\)\\)');
    assert.equal(
      query.escapeLuceneText('!T.O.O.H.! "x" a:b ~c^2 *?\\ [ ] { } + - & |'),
      '\\!T.O.O.H.\\! \\"x\\" a\\:b \\~c\\^2 \\*\\?\\\\ \\[ \\] \\{ \\} \\+ \\- \\& \\|'
    );
    assert.equal(query.escapeLuceneText('  Blink-182  '), 'Blink\\-182');
  });

  it('builds the artist search without the ignored inc parameter', () => {
    const endpoint = query.artistSearchEndpoint('AC/DC');
    assert.ok(endpoint.startsWith('artist/?'));
    assert.equal(luceneOf(endpoint), 'AC\\/DC');
    const params = new URL(endpoint, 'https://musicbrainz.org/ws/2/')
      .searchParams;
    assert.equal(params.get('limit'), String(query.ARTIST_SEARCH_LIMIT));
    assert.equal(params.get('fmt'), 'json');
    assert.equal(params.has('inc'), false);
  });

  it('filters album search to albums and EPs inside the query', () => {
    const endpoint = query.albumSearchEndpoint('Blackwater Park');
    assert.ok(endpoint.startsWith('release-group/?'));
    assert.equal(
      luceneOf(endpoint),
      '(Blackwater Park) AND (primarytype:album OR primarytype:ep)'
    );
    assert.equal(
      new URL(endpoint, 'https://musicbrainz.org/ws/2/').searchParams.has(
        'type'
      ),
      false
    );
    assert.equal(
      luceneOf(query.albumSearchEndpoint('Live (Remastered)')),
      '(Live \\(Remastered\\)) AND (primarytype:album OR primarytype:ep)'
    );
  });

  it('joins artist credits with their own join phrases', () => {
    assert.equal(
      query.formatArtistCredit([
        { name: 'Ulver', joinphrase: ' & ' },
        { name: 'Sunn O)))', joinphrase: ' feat. ' },
        { artist: { name: 'Guest' }, joinphrase: '' },
      ]),
      'Ulver & Sunn O))) feat. Guest'
    );
    assert.equal(
      query.formatArtistCredit([{ name: 'A' }, { name: 'B' }]),
      'A, B'
    );
    assert.equal(query.formatArtistCredit([]), 'Unknown Artist');
    assert.equal(query.formatArtistCredit(undefined), 'Unknown Artist');
  });
});
