const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');

describe('track-pick-service module', () => {
  let createTrackPickService;
  let state;

  beforeEach(async () => {
    const module = await import('../src/js/modules/track-pick-service.js');
    createTrackPickService = module.createTrackPickService;
    state = await import('../src/js/modules/app-state.js');
  });

  function serviceRecording(calls) {
    return createTrackPickService({
      apiCall: async (url, options) => {
        calls.push([url, options]);
        return JSON.parse(options.body);
      },
    });
  }

  function seed(item) {
    state.setLists({ list: { _data: [{ _id: 'item-1', ...item }] } });
  }

  it('puts a track in the pressed slot and leaves the other slot alone', async () => {
    seed({ primary_track: 'Track A', secondary_track: 'Track B' });
    const calls = [];
    const result = await serviceRecording(calls).updateTrackPick(
      'item-1',
      'Track C',
      'primary'
    );
    assert.deepStrictEqual(calls, [
      [
        '/api/track-picks/item-1',
        {
          method: 'PUT',
          body: JSON.stringify({
            primary_track: 'Track C',
            secondary_track: 'Track B',
          }),
        },
      ],
    ]);
    assert.deepStrictEqual(result, {
      primaryTrack: 'Track C',
      secondaryTrack: 'Track B',
    });
  });

  it('swaps the two picks explicitly', async () => {
    seed({ primary_track: 'Track A', secondary_track: 'Track B' });
    const calls = [];
    const result = await serviceRecording(calls).swapTrackPicks('item-1');
    assert.deepStrictEqual(JSON.parse(calls[0][1].body), {
      primary_track: 'Track B',
      secondary_track: 'Track A',
    });
    assert.deepStrictEqual(result, {
      primaryTrack: 'Track B',
      secondaryTrack: 'Track A',
    });
  });

  it('allows a second pick without a first pick', async () => {
    seed({ primary_track: null, secondary_track: null });
    const calls = [];
    await serviceRecording(calls).updateTrackPick(
      'item-1',
      'Track B',
      'secondary'
    );
    assert.deepStrictEqual(JSON.parse(calls[0][1].body), {
      primary_track: null,
      secondary_track: 'Track B',
    });
  });

  it('queues typed slot numbers so quick edits build on each other', async () => {
    seed({ primary_track: '', secondary_track: '' });
    const calls = [];
    const service = serviceRecording(calls);
    await Promise.all([
      service.setTrackPickSlot('item-1', 'primary', '#2'),
      service.setTrackPickSlot('item-1', 'secondary', '#5'),
    ]);
    assert.deepStrictEqual(JSON.parse(calls[1][1].body), {
      primary_track: '#2',
      secondary_track: '#5',
    });
  });

  it('clears the other slot when a typed number matches it', async () => {
    seed({ primary_track: '#3', secondary_track: '#4' });
    const calls = [];
    await serviceRecording(calls).setTrackPickSlot('item-1', 'secondary', '#3');
    assert.deepStrictEqual(JSON.parse(calls[0][1].body), {
      primary_track: null,
      secondary_track: '#3',
    });
  });

  it('clears track picks via API and returns normalized empty picks', async () => {
    const calls = [];
    const service = createTrackPickService({
      apiCall: async (url, options) => {
        calls.push([url, options]);
        return null;
      },
    });

    const result = await service.clearTrackPicks('item-2');

    assert.deepStrictEqual(calls, [
      [
        '/api/track-picks/item-2',
        {
          method: 'PUT',
          body: JSON.stringify({ primary_track: null, secondary_track: null }),
        },
      ],
    ]);
    assert.deepStrictEqual(result, {
      primaryTrack: '',
      secondaryTrack: '',
    });
  });
});
