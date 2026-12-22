const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');
const {
  parseAlbumLink,
} = require('../services/external-identity/album-link-policy');

function element({
  text = '',
  href = '',
  attributes = {},
  children = {},
} = {}) {
  return {
    textContent: text,
    href,
    getAttribute: (name) => attributes[name] ?? null,
    querySelectorAll: (selector) => children[selector] || [],
  };
}

function documentFrom(selectors) {
  return {
    querySelector: (selector) => selectors[selector]?.[0] || null,
    querySelectorAll: (selector) => selectors[selector] || [],
  };
}

function loadExtractor() {
  delete globalThis.AlbumIdentity;
  delete globalThis.RymAlbumExtractor;
  delete require.cache[
    require.resolve('../browser-extension/album-identity-service.js')
  ];
  delete require.cache[
    require.resolve('../browser-extension/rym-album-extractor.js')
  ];
  require('../browser-extension/album-identity-service.js');
  require('../browser-extension/rym-album-extractor.js');
}

describe('RateYourMusic album observation extractor', () => {
  beforeEach(loadExtractor);

  it('prefers structured display names and preserves punctuation, Unicode and meaningful digits', () => {
    const document = documentFrom({
      'h1.album_title': [element({ text: '音楽: Volume 2' })],
      '[itemprop="byArtist"] [itemprop="name"]': [
        element({ text: 'blink-182' }),
      ],
    });
    document.title = 'Incorrect name by Incorrect artist - Rate Your Music';
    const identity = globalThis.RymAlbumExtractor.extractIdentity(
      document,
      'https://rateyourmusic.com/release/album/blink-182/music-volume-2-3/'
    );
    assert.equal(identity.artist, 'blink-182');
    assert.equal(identity.title, '音楽: Volume 2');
    assert.equal(
      identity.canonicalPath,
      '/release/album/blink-182/music-volume-2-3/'
    );
  });

  it('retains multi-artist join phrases from the detail title rather than choosing one credit', () => {
    const document = documentFrom({
      'h1.album_title': [element({ text: 'Bookends' })],
      '[itemprop="byArtist"] [itemprop="name"]': [
        element({ text: 'Simon' }),
        element({ text: 'Garfunkel' }),
      ],
    });
    document.title =
      'Bookends by Simon & Garfunkel (Album, Folk Rock) - Rate Your Music';
    const identity = globalThis.RymAlbumExtractor.extractIdentity(
      document,
      'https://rateyourmusic.com/release/album/simon-and-garfunkel/bookends/'
    );
    assert.equal(identity.artist, 'Simon & Garfunkel');
    assert.equal(identity.title, 'Bookends');
  });

  it('extracts canonical identity, ordered taxonomy, descriptors, and all platforms', () => {
    const primary = [
      element({ text: 'Art Rock' }),
      element({ text: 'Post-Rock' }),
    ];
    const secondary = [
      element({ text: 'Experimental Rock' }),
      element({ text: 'Ambient' }),
    ];
    const descriptorText = element({ text: 'atmospheric, melancholic' });
    const languageRow = element({
      children: {
        'th.info_hdr': [element({ text: 'Languages' })],
        'td a': [element({ text: 'English' })],
      },
    });
    const scenesRow = element({
      children: {
        'th.info_hdr': [element({ text: 'Scenes' })],
        '.release_pri_genres a': [element({ text: 'Canterbury Scene' })],
      },
    });
    const movementsRow = element({
      children: {
        'th.info_hdr': [element({ text: 'Movements' })],
        '.release_pri_genres a': [element({ text: 'Rock Against Communism' })],
      },
    });
    const releaseTypeRow = element({
      children: {
        'th.info_hdr': [element({ text: 'Type' })],
        td: [element({ text: 'Album' })],
      },
    });
    const labelsRow = element({
      children: {
        'th.info_hdr': [element({ text: 'Labels' })],
        'td a[href*="/label/"]': [element({ text: 'Example Records' })],
        td: [element({ text: 'Example Records' })],
      },
    });
    const catalogNumbersRow = element({
      children: {
        'th.info_hdr': [element({ text: 'Catalog number' })],
        td: [element({ text: 'EX-001' })],
      },
    });
    const creditsRow = element({
      children: {
        td: [
          element({ text: 'Jane Doe' }),
          element({ text: 'Vocals, Guitar' }),
        ],
      },
    });
    const platformUrls = [
      'https://open.spotify.com/album/0123456789012345678901',
      'https://music.apple.com/us/album/example/1',
      'https://www.qobuz.com/us-en/album/example/id',
      'https://listen.tidal.com/album/1',
      'https://artist.bandcamp.com/album/example',
      'https://soundcloud.com/artist/example',
      'https://youtu.be/abcdefghijk',
    ];
    const mediaScope = element({
      children: {
        'a[href]': platformUrls.map((href) => element({ href })),
      },
    });
    const section = element();
    const doc = documentFrom({
      '[data-album-id]': [
        element({ attributes: { 'data-album-id': 'Album123' } }),
      ],
      '.release_pri_genres': [section],
      '.release_pri_genres .genre': primary,
      '.release_sec_genres': [section],
      '.release_sec_genres .genre': secondary,
      '.release_descriptors': [section],
      '.release_descriptors .release_pri_descriptors': [descriptorText],
      'table.album_info tr': [
        languageRow,
        scenesRow,
        movementsRow,
        releaseTypeRow,
        labelsRow,
        catalogNumbersRow,
      ],
      '.release_credits tr': [creditsRow],
      '.release_media_links': [mediaScope],
    });

    const observation = globalThis.RymAlbumExtractor.extract(
      doc,
      'http://www.rateyourmusic.com/release/album/talk-talk/spirit-of-eden/?x=1#reviews'
    );

    assert.strictEqual(observation.schemaVersion, 1);
    assert.strictEqual(
      observation.taxonomy.sourceUrl,
      observation.identity.canonicalUrl
    );
    assert.strictEqual(observation.taxonomy.complete, true);
    assert.deepStrictEqual(observation.identity, {
      numericId: '123',
      canonicalPath: '/release/album/talk-talk/spirit-of-eden/',
      canonicalUrl:
        'https://rateyourmusic.com/release/album/talk-talk/spirit-of-eden/',
      artist: 'Talk Talk',
      title: 'Spirit Of Eden',
    });
    assert.deepStrictEqual(observation.taxonomy.primaryGenres, [
      'Art Rock',
      'Post-Rock',
    ]);
    assert.deepStrictEqual(observation.taxonomy.secondaryGenres, [
      'Experimental Rock',
      'Ambient',
    ]);
    assert.deepStrictEqual(observation.taxonomy.descriptors, [
      'atmospheric',
      'melancholic',
    ]);
    assert.deepStrictEqual(observation.taxonomy.languages, ['English']);
    assert.deepStrictEqual(observation.taxonomy.scenes, ['Canterbury Scene']);
    assert.deepStrictEqual(observation.taxonomy.movements, [
      'Rock Against Communism',
    ]);
    assert.strictEqual(observation.taxonomy.releaseType, 'Album');
    assert.deepStrictEqual(observation.taxonomy.labels, [
      { name: 'Example Records', catalogNumber: 'EX-001' },
    ]);
    assert.deepStrictEqual(observation.taxonomy.credits, [
      { name: 'Jane Doe', roles: ['Vocals', 'Guitar'] },
    ]);
    assert.deepStrictEqual(
      observation.platformLinks.map(({ service }) => service),
      [
        'spotify',
        'itunes',
        'qobuz',
        'tidal',
        'bandcamp',
        'soundcloud',
        'youtube',
      ]
    );
    assert.ok(
      observation.platformLinks.every(({ service, url }) =>
        parseAlbumLink(url, service)
      )
    );
    assert.strictEqual(
      observation.taxonomy.extractorVersion,
      'rym-extension/1.10.2'
    );
    assert.ok(!Number.isNaN(Date.parse(observation.taxonomy.capturedAt)));
    assert.deepStrictEqual(Object.keys(observation).sort(), [
      'identity',
      'platformLinks',
      'schemaVersion',
      'taxonomy',
    ]);
  });

  it('accepts only exact fixture-backed Album ID text', () => {
    const valid = documentFrom({
      '.album_id': [element({ text: '[Album98765]' })],
    });
    const invalid = documentFrom({
      '.album_id': [element({ text: 'Release [Album98765]' })],
    });
    const url =
      'https://rateyourmusic.com/release/album/artist-name/album-name/';

    assert.strictEqual(
      globalThis.RymAlbumExtractor.extract(valid, url).identity.numericId,
      '98765'
    );
    assert.strictEqual(
      globalThis.RymAlbumExtractor.extract(invalid, url).identity.numericId,
      null
    );
  });

  it('falls back to descriptor-row meta content', () => {
    const descriptorRow = element({
      children: {
        'meta[content]': [
          element({ attributes: { content: ' atmospheric' } }),
          element({ attributes: { content: 'melancholic' } }),
        ],
      },
    });
    const doc = documentFrom({
      '.release_descriptors': [descriptorRow],
      'tr.release_descriptors': [descriptorRow],
    });

    const observation = globalThis.RymAlbumExtractor.extract(
      doc,
      'https://rateyourmusic.com/release/album/artist/album/'
    );

    assert.deepStrictEqual(observation.taxonomy.descriptors, [
      'atmospheric',
      'melancholic',
    ]);
  });

  it('rejects platform host spoofing instead of matching URL substrings', () => {
    const mediaScope = element({
      children: {
        'a[href]': [
          element({
            href: 'https://open.spotify.com.evil.example/album/spoof',
          }),
          element({
            href: 'https://evil.example/?next=open.spotify.com/album/spoof',
          }),
          element({
            href: 'https://open.spotify.com/album/0123456789012345678901',
          }),
        ],
      },
    });
    const observation = globalThis.RymAlbumExtractor.extract(
      documentFrom({ '.release_media_links': [mediaScope] }),
      'https://rateyourmusic.com/release/album/artist/album/'
    );

    assert.deepStrictEqual(observation.platformLinks, [
      {
        service: 'spotify',
        url: 'https://open.spotify.com/album/0123456789012345678901',
      },
    ]);
  });

  it('keeps platform link order across overlapping scopes and returns an empty list without links', () => {
    const url = 'https://rateyourmusic.com/release/album/artist/album/';
    const first = element({ href: 'https://listen.tidal.com/album/1' });
    const second = element({ href: 'https://artist.bandcamp.com/album/demo' });
    const scope = element({ children: { 'a[href]': [first] } });
    const outer = element({ children: { 'a[href]': [first, second] } });
    const { extract } = globalThis.RymAlbumExtractor;
    const page = documentFrom({
      '.release_media_links': [scope],
      '.release_left_column': [outer, scope],
    });
    assert.deepStrictEqual(extract(page, url).platformLinks, [
      { service: 'tidal', url: first.href },
      { service: 'bandcamp', url: second.href },
    ]);
    assert.deepStrictEqual(extract(documentFrom({}), url).platformLinks, []);
  });

  it('rejects raw and percent-encoded control characters without excluding Unicode titles', () => {
    const { canonicalizeRymAlbumUrl } = globalThis.AlbumIdentity;
    const url = (part) =>
      `https://rateyourmusic.com/release/album/artist/a${part}b/`;
    for (const code of [0, 9, 10, 13, 31, 92, 127, 128, 159]) {
      const char = String.fromCharCode(code);
      assert.strictEqual(canonicalizeRymAlbumUrl(url(char)), null);
      assert.strictEqual(
        canonicalizeRymAlbumUrl(url(encodeURIComponent(char))),
        null
      );
    }
    for (const part of ['%20', '~', '%C2%A0', '東京', '🎵']) {
      assert.ok(canonicalizeRymAlbumUrl(url(part)));
    }
  });

  it('rejects non-RYM hosts and non-album release paths', () => {
    const identity = globalThis.AlbumIdentity;
    assert.strictEqual(
      identity.getAlbumIdentityFromUrl(
        'https://rateyourmusic.com.evil.example/release/album/a/b/'
      ),
      null
    );
    assert.strictEqual(
      identity.getAlbumIdentityFromUrl(
        'https://rateyourmusic.com/release/single/a/b/'
      ),
      null
    );
    assert.strictEqual(
      identity.getAlbumIdentityFromUrl(
        'https://rateyourmusic.com/release/album/a/b/extra/'
      ),
      null
    );
    assert.strictEqual(
      identity.getAlbumIdentityFromUrl(
        'https://rateyourmusic.com/release/album/a%2Fb/album/'
      ),
      null
    );
    assert.strictEqual(
      identity.getAlbumIdentityFromUrl(
        'https://rateyourmusic.com/release//album/a/b/'
      ),
      null
    );
  });
});
