const { describe, it } = require('node:test');
const assert = require('node:assert');

const taxonomy = {
  rym: {
    primary_genres: ['Post-Rock', '<script>bad()</script>'],
    secondary_genres: ['Ambient'],
    descriptors: ['Atmospheric', 'Nocturnal'],
    languages: ['English'],
    scenes: ['Canterbury Scene'],
    movements: ['New Wave'],
    release_type: 'Album',
    labels: [
      { name: 'Example Records', catalog_number: 'EX-001' },
      { name: '<script>Label</script>' },
    ],
    credits: [
      { name: 'Jane Doe', roles: ['Vocals', 'Guitar'] },
      { name: '<script>Person</script>', roles: [] },
    ],
    source_url:
      'https://rateyourmusic.com/release/album/artist/record/?a=1&b=2',
  },
};

describe('taxonomy-details', () => {
  it('renders all RYM taxonomy groups and a safe source link', async () => {
    const { renderTaxonomyContent } =
      await import('../src/js/modules/album-display/taxonomy-details.js');

    const html = renderTaxonomyContent(taxonomy);

    assert.match(html, /<dl class="album-taxonomy-panel">/);
    assert.match(html, /<dt>Primary<\/dt>/);
    assert.match(html, /Post-Rock, &lt;script&gt;bad\(\)&lt;\/script&gt;/);
    assert.match(html, /<dt>Secondary<\/dt><dd>Ambient<\/dd>/);
    assert.match(html, /<dt>Descriptors<\/dt><dd>Atmospheric, Nocturnal<\/dd>/);
    assert.match(html, /<dt>Languages<\/dt><dd>English<\/dd>/);
    assert.match(html, /<dt>Scenes<\/dt><dd>Canterbury Scene<\/dd>/);
    assert.match(html, /<dt>Movements<\/dt><dd>New Wave<\/dd>/);
    assert.match(html, /<dt>Release type<\/dt><dd>Album<\/dd>/);
    assert.match(
      html,
      /<dt>Labels<\/dt><dd>Example Records \(EX-001\), &lt;script&gt;Label&lt;\/script&gt;<\/dd>/
    );
    assert.match(
      html,
      /<dt>Credits<\/dt><dd>Jane Doe - Vocals, Guitar, &lt;script&gt;Person&lt;\/script&gt;<\/dd>/
    );
    assert.match(
      html,
      /href="https:\/\/rateyourmusic\.com\/release\/album\/artist\/record\/\?a=1&amp;b=2"/
    );
    assert.match(html, /target="_blank" rel="noopener noreferrer"/);
  });

  it('renders an unsafe source as non-clickable text', async () => {
    const { renderTaxonomyContent } =
      await import('../src/js/modules/album-display/taxonomy-details.js');
    const html = renderTaxonomyContent({
      rym: {
        primary_genres: ['Rock'],
        secondary_genres: [],
        descriptors: [],
        source_url:
          'https://rateyourmusic.com.evil.test/release/album/artist/record/',
      },
    });

    assert.doesNotMatch(html, /<a /);
    assert.match(html, /<dt>Source<\/dt><dd><span>Unavailable<\/span><\/dd>/);
  });

  it('renders trigger-only desktop and mobile controls without inline taxonomy', async () => {
    const { renderTaxonomyTrigger } =
      await import('../src/js/modules/album-display/taxonomy-details.js');

    const desktop = renderTaxonomyTrigger(taxonomy, {
      albumName: 'Record',
      artist: 'Artist',
    });
    assert.match(desktop, /class="taxonomy-trigger"/);
    assert.match(desktop, /data-album-name="Record"/);
    assert.doesNotMatch(desktop, />Taxonomy</);
    assert.doesNotMatch(desktop, /<details|<dt>|album-taxonomy-panel/);
    assert.doesNotMatch(desktop, /icon-filled/);
    const mobile = renderTaxonomyTrigger(taxonomy, { mobile: true });
    assert.match(mobile, /taxonomy-trigger-mobile/);
    assert.match(mobile, /fa-tags icon-filled/);
    assert.strictEqual(renderTaxonomyTrigger(null), '');
    assert.strictEqual(renderTaxonomyTrigger({ manual_overrides: {} }), '');
  });
});
