const { describe, it } = require('node:test');
const assert = require('node:assert');

const {
  dialogShell,
  dialogPanel,
  dialogEyebrow,
  dialogOverlayClasses,
  dialogChoice,
  dialogSubject,
} = require('../utils/dialog-shell.mjs');

describe('dialog shell', () => {
  it('builds a hidden overlay with a labelled dialog, body and footer', () => {
    const html = dialogShell({
      id: 'demo',
      title: 'Title',
      eyebrow: dialogEyebrow('Edit list', 'Albums'),
      body: '<p>Body</p>',
      footer: '<button>Save</button>',
    });

    assert.match(
      html,
      /^<div id="demo" class="hidden fixed inset-0 modal-overlay dialog-overlay modal-layer dialog-overlay--sheet"/
    );
    assert.match(
      html,
      /class="dialog dialog--md" role="dialog" aria-modal="true" aria-labelledby="demoTitle"/
    );
    assert.match(
      html,
      /<h3 class="display-title dialog-title" id="demoTitle">Title<\/h3>/
    );
    assert.match(
      html,
      /Edit list <span class="dialog-eyebrow-sep" aria-hidden="true">·<\/span> <span class="dialog-eyebrow-subject">Albums<\/span>/
    );
    assert.match(html, /<div class="dialog-body"><p>Body<\/p><\/div>/);
    assert.match(
      html,
      /<span class="dialog-hint" aria-hidden="true">Esc to close<\/span>/
    );
    assert.match(
      html,
      /<div class="dialog-actions"><button>Save<\/button><\/div>/
    );
    // Close and back both carry the close hook createModal wires up.
    assert.strictEqual(html.match(/data-dialog-close/g).length, 2);
  });

  it('keeps small dialogs as cards on phones and honours layers', () => {
    assert.strictEqual(
      dialogOverlayClasses({ size: 'sm', layer: 'top', hidden: false }),
      'fixed inset-0 modal-overlay dialog-overlay modal-layer-top'
    );
    assert.match(
      dialogOverlayClasses({ layer: 'unknown' }),
      / modal-layer dialog-overlay--sheet$/
    );
  });

  it('omits the footer without actions and the hint when asked', () => {
    assert.doesNotMatch(
      dialogPanel({ id: 'x', title: 'T', body: '' }),
      /dialog-foot/
    );
    assert.doesNotMatch(
      dialogPanel({ id: 'x', title: 'T', body: '', footer: 'f', hint: false }),
      /dialog-hint/
    );
  });

  it('falls back to md for an unknown size and passes ids through', () => {
    const html = dialogPanel({
      id: 'x',
      title: 'T',
      titleId: 'customTitle',
      size: 'xl',
      body: '',
      bodyId: 'b',
      footer: 'f',
      footerId: 'ft',
      footerClass: 'hidden',
      eyebrowId: 'eb',
    });
    assert.match(html, /dialog--md/);
    assert.match(html, /aria-labelledby="customTitle"/);
    assert.match(html, /<p class="dialog-eyebrow" id="eb"><\/p>/);
    assert.match(html, /class="dialog-body" id="b"/);
    assert.match(html, /<footer class="dialog-foot hidden" id="ft">/);
  });

  it('renders choices and the album subject with stable ids', () => {
    assert.match(
      dialogChoice('pick', 'Spotify', 'Play there', 'fab fa-spotify'),
      /<button type="button" id="pick" class="dialog-choice"><i class="fab fa-spotify" aria-hidden="true"><\/i>.*Spotify.*Play there/
    );
    const subject = dialogSubject('reasoning');
    for (const id of [
      'reasoningAlbumCover',
      'reasoningAlbumTitle',
      'reasoningArtistName',
    ]) {
      assert.match(subject, new RegExp(`id="${id}"`));
    }
  });
});
