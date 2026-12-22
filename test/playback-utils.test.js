const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeForMatch } = require('../src/js/utils/normalization.js');
const {
  isAlbumMatchingPlayback,
} = require('../src/js/modules/playback-utils.js');

describe('playback name normalization', () => {
  for (const input of [null, undefined, '', '   ', '!!!???']) {
    it(`returns an empty key for ${JSON.stringify(input)}`, () => {
      assert.equal(normalizeForMatch(input), '');
    });
  }

  for (const [input, expected] of [
    ['  HELLO   WORLD  ', 'hello world'],
    ["Rock 'n' Roll", 'rock n roll'],
    ['AC/DC', 'acdc'],
    ["Guns N' Roses", 'guns n roses'],
    ['Tom & Jerry', 'tom jerry'],
    ['Track 123', 'track 123'],
    ['1984', '1984'],
    ['Abbey Road (Remastered)', 'abbey road remastered'],
    ['Greatest Hits: Vol. 1', 'greatest hits vol 1'],
    ['Self-Titled', 'selftitled'],
  ]) {
    it(`normalizes "${input}"`, () => {
      assert.equal(normalizeForMatch(input), expected);
    });
  }

  it('preserves the length of long ASCII names', () => {
    assert.equal(normalizeForMatch('A'.repeat(1000)), 'a'.repeat(1000));
  });

  // The current playback matcher discards accented letters. Transliteration
  // would change which album rows light up and needs a separate decision.
  it('drops precomposed accented letters from the playback key', () => {
    for (const [name, key] of [
      ['Café', 'caf'],
      ['naïve', 'nave'],
      ['résumé', 'rsum'],
      ['señor', 'seor'],
      ['niño', 'nio'],
      ['Björk', 'bjrk'],
      ['Mötley Crüe', 'mtley cre'],
    ]) {
      assert.equal(normalizeForMatch(name), key);
    }
  });
});

describe('playback matching by album and artist', () => {
  const abbeyRoad = { album: 'Abbey Road', artist: 'The Beatles' };

  it('requires the list entry and both playback names', () => {
    for (const entry of [
      null,
      {},
      { artist: 'The Beatles' },
      { album: 'Abbey Road' },
    ]) {
      assert.equal(
        isAlbumMatchingPlayback(entry, 'Abbey Road', 'The Beatles'),
        false
      );
    }
    assert.equal(
      isAlbumMatchingPlayback(abbeyRoad, null, 'The Beatles'),
      false
    );
    assert.equal(isAlbumMatchingPlayback(abbeyRoad, 'Abbey Road', null), false);
  });

  for (const [album, artist, playingAlbum, playingArtist] of [
    ['Abbey Road', 'The Beatles', 'Abbey Road', 'The Beatles'],
    ['ABBEY ROAD', 'THE BEATLES', 'abbey road', 'the beatles'],
    ["Rock 'n' Roll", 'AC/DC', 'Rock n Roll', 'ACDC'],
    ['Some  Album', 'Some  Artist', 'Some Album', 'Some Artist'],
    ['Album!?', 'Artist & Co.', 'Album', 'Artist Co'],
    ["What's Going On", 'Marvin Gaye', 'What’s Going On', 'Marvin Gaye'],
    ['Led Zeppelin', 'Led Zeppelin', 'Led Zeppelin', 'Led Zeppelin'],
    [
      'Appetite for Destruction',
      "Guns N' Roses",
      'Appetite for Destruction',
      'Guns N Roses',
    ],
    ['Homogenic', 'Björk', 'Homogenic', 'BJÖRK'],
  ]) {
    it(`matches "${album}" by ${artist}`, () => {
      assert.equal(
        isAlbumMatchingPlayback({ album, artist }, playingAlbum, playingArtist),
        true
      );
    });
  }

  for (const [album, artist, playingAlbum, playingArtist] of [
    ['Abbey Road', 'The Beatles', 'Revolver', 'The Beatles'],
    ['Greatest Hits', 'Artist A', 'Greatest Hits', 'Artist B'],
    ['Album X', 'Artist X', 'Album Y', 'Artist Y'],
    [
      'Dark Side of the Moon',
      'Pink Floyd',
      'Dark Side of the Moon (Remastered)',
      'Pink Floyd',
    ],
    [
      'Bridge Over Troubled Water',
      'Simon & Garfunkel',
      'Bridge Over Troubled Water',
      'Simon and Garfunkel',
    ],
    ['Please Please Me', 'The Beatles', 'Please Please Me', 'Beatles'],
    ['Café Album', 'Señor Artist', 'Cafe Album', 'Senor Artist'],
    ['Homogenic', 'Björk', 'Homogenic', 'Bjork'],
    ['Shout at the Devil', 'Mötley Crüe', 'Shout at the Devil', 'Motley Crue'],
  ]) {
    it(`distinguishes "${album}" by ${artist} from "${playingAlbum}" by ${playingArtist}`, () => {
      assert.equal(
        isAlbumMatchingPlayback({ album, artist }, playingAlbum, playingArtist),
        false
      );
    });
  }
});
