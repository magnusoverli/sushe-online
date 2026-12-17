const { describe, it, beforeEach, mock } = require('node:test');
const assert = require('node:assert');

const rows = [
  { title: 'Sweet Leaf', number: '1', duration: '5:05' },
  { title: 'Into the Void', number: '8', duration: '6:12' },
  { title: 'Solitude', number: '7', duration: '5:02' },
];

function model(overrides = {}) {
  return {
    album: 'Master of Reality',
    artist: 'Black Sabbath',
    variant: 'popover',
    status: 'ready',
    rows,
    picks: { primary: 'Into the Void', secondary: '' },
    rawPicks: { primary: 'Into the Void', secondary: '' },
    nowPlaying: null,
    canPlay: true,
    filter: '',
    focusedTitle: 'Into the Void',
    ...overrides,
  };
}

describe('track picker view', () => {
  let view;

  beforeEach(async () => {
    view = await import('../src/js/modules/track-picker/track-picker-view.js');
  });

  it('gives every row an I and a II button and marks the picked one', () => {
    const html = view.renderTrackPicker(model());
    assert.strictEqual((html.match(/data-tp-pick="primary"/g) || []).length, 3);
    assert.strictEqual(
      (html.match(/data-tp-pick="secondary"/g) || []).length,
      3
    );
    assert.match(
      html,
      /class="tp-chip is-on" data-tp-pick="primary" aria-pressed="true" aria-label="Into the Void as I"/
    );
    // Rows themselves are not pick targets.
    assert.doesNotMatch(html, /data-tp-row="[^"]*"[^>]*data-tp-pick/);
  });

  it('shows both slots, an empty second slot and an enabled swap', () => {
    const html = view.renderTrackPicker(model());
    assert.match(html, /tp-slot--empty" data-slot="secondary"/);
    assert.match(html, /No second pick/);
    assert.doesNotMatch(html, /data-tp-swap disabled/);
  });

  it('disables swap with no picks', () => {
    const html = view.renderTrackPicker(
      model({ picks: { primary: '', secondary: '' } })
    );
    assert.match(html, /data-tp-swap disabled/);
  });

  it('shows the equaliser after the playing picked track only', () => {
    const html = view.renderTrackPicker(
      model({ nowPlaying: { title: 'Into the Void', state: 'playing' } })
    );
    // Slot and row.
    assert.strictEqual((html.match(/np-eq--on/g) || []).length, 2);
    const unpicked = view.renderTrackPicker(
      model({ nowPlaying: { title: 'Solitude', state: 'playing' } })
    );
    assert.doesNotMatch(unpicked, /np-eq--on/);
  });

  it('offers a filter only for long albums and filters by title', () => {
    assert.doesNotMatch(view.renderTrackPicker(model()), /data-tp-filter/);
    const many = Array.from(
      { length: view.TRACK_PICKER_FILTER_MIN_TRACKS },
      (_, i) => ({
        title: `Song ${i + 1}`,
        number: String(i + 1),
        duration: '',
      })
    );
    assert.match(
      view.renderTrackPicker(model({ rows: many })),
      /Filter 13 tracks/
    );
    assert.deepStrictEqual(
      view.filterTrackRows(rows, 'void').map((row) => row.title),
      ['Into the Void']
    );
  });

  it('renders loading placeholders and a failure fallback with number fields', () => {
    assert.match(
      view.renderTrackPicker(model({ status: 'loading' })),
      /tp-skeleton/
    );
    const failed = view.renderTrackPicker(
      model({
        status: 'failed',
        rawPicks: { primary: '#3', secondary: '' },
      })
    );
    assert.match(failed, /data-tp-retry/);
    assert.match(failed, /data-tp-manual="primary" value="3"/);
    assert.match(failed, /data-tp-manual="secondary" value=""/);
  });

  it('escapes track and album text', () => {
    const html = view.renderTrackPicker(
      model({
        album: '<b>',
        rows: [{ title: '"x" & <y>', number: '1', duration: '' }],
      })
    );
    assert.doesNotMatch(html, /<b>/);
    assert.match(html, /&quot;x&quot; &amp; &lt;y&gt;/);
  });

  it('summarises both picks for Edit details', () => {
    const summary = view.renderTrackPickSummary({
      primary_track: '',
      secondary_track: '#2',
      tracks: [{ name: 'One' }, { name: 'Two' }],
    });
    assert.match(summary, /is-empty">None/);
    assert.match(summary, />Two</);
  });
});

describe('track picker rows', () => {
  it('sorts by position and numbers rows', async () => {
    const { buildTrackRows } =
      await import('../src/js/modules/track-picker/track-picker.js');
    const built = buildTrackRows(
      [
        { name: 'B', position: 2, length: 1000 },
        { name: 'A', position: 1 },
      ],
      (track) => (track.length ? '0:01' : '')
    );
    assert.deepStrictEqual(built, [
      { title: 'A', number: '1', duration: '' },
      { title: 'B', number: '2', duration: '0:01' },
    ]);
  });
});

describe('track picker keys', () => {
  let createTrackPickerKeys;

  beforeEach(async () => {
    ({ createTrackPickerKeys } =
      await import('../src/js/modules/track-picker/track-picker-keys.js'));
  });

  function setup(focused = 'Into the Void') {
    const actions = {
      getRows: () => rows,
      getFocused: () => focused,
      setFocused: mock.fn(),
      pick: mock.fn(),
      clear: mock.fn(),
      swap: mock.fn(),
      play: mock.fn(),
      close: mock.fn(),
    };
    return { actions, keys: createTrackPickerKeys(actions) };
  }

  const press = (keys, key, target = { matches: () => false }) => {
    const event = {
      key,
      target,
      preventDefault: mock.fn(),
      stopPropagation: mock.fn(),
    };
    keys.handle(event);
    return event;
  };

  it('maps 1, 2, S, Space, Backspace and Escape to their actions', () => {
    const { actions, keys } = setup();
    press(keys, '1');
    press(keys, '2');
    press(keys, 's');
    press(keys, ' ');
    press(keys, 'Backspace');
    press(keys, 'Escape');
    assert.deepStrictEqual(actions.pick.mock.calls[0].arguments, [
      'Into the Void',
      'primary',
    ]);
    assert.deepStrictEqual(actions.pick.mock.calls[1].arguments, [
      'Into the Void',
      'secondary',
    ]);
    assert.strictEqual(actions.swap.mock.callCount(), 1);
    assert.strictEqual(actions.play.mock.callCount(), 1);
    assert.strictEqual(actions.clear.mock.callCount(), 1);
    assert.strictEqual(actions.close.mock.callCount(), 1);
  });

  it('moves the focused row with the arrow keys, clamped to the list', () => {
    const { actions, keys } = setup('Solitude');
    press(keys, 'ArrowDown');
    press(keys, 'ArrowUp');
    assert.deepStrictEqual(
      actions.setFocused.mock.calls.map((call) => call.arguments[0]),
      ['Solitude', 'Into the Void']
    );
  });

  it('leaves typing in the filter alone, Enter never picks', () => {
    const { actions, keys } = setup();
    press(keys, '1', { matches: (s) => s === '[data-tp-filter]' });
    press(keys, 'Enter');
    assert.strictEqual(actions.pick.mock.callCount(), 0);
  });
});
