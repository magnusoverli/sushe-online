const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setImmediate: tick } = require('node:timers/promises');

const receiver = { kind: 'audiooutput', deviceId: 'a', label: 'Receiver' };

function memory() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key),
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

async function fixture(options = {}) {
  const { createAudioOutputs } =
    await import('../src/js/modules/my-audio/outputs.js');
  const calls = [];
  const messages = [];
  const devices = Object.assign(new globalThis.EventTarget(), {
    enumerateDevices: async () => [receiver],
    ...options.devices,
  });
  const state = { calls, devices, messages };
  state.outputs = createAudioOutputs({
    audio: { setSinkId: async (id) => calls.push(id) },
    userId: 'listener',
    storage: memory(),
    notify: (message) => messages.push(message),
    render: (view) => {
      state.view = view;
    },
    ...options,
    devices,
  });
  await tick();
  return state;
}

test('only distinct audio outputs are offered, including a single system default', async () => {
  const { view } = await fixture({
    devices: {
      enumerateDevices: async () => [
        { kind: 'audioinput', deviceId: 'mic' },
        { kind: 'videoinput', deviceId: 'cam' },
        { kind: 'audiooutput', deviceId: 'default' },
        { kind: 'audiooutput', deviceId: '' },
        receiver,
        receiver,
      ],
    },
  });
  assert.deepEqual(
    view.choices.map((item) => item.id),
    ['', 'a']
  );
  assert.equal(view.active.id, '');
  assert.equal(view.canPick, false);
});

test('successful choices persist only for this user until explicitly reset', async () => {
  const storage = memory();
  const first = await fixture({ storage });
  await first.outputs.change(first.view.choices[1]);
  first.outputs.destroy();
  const other = await fixture({ storage, userId: 'other' });
  assert.deepEqual(other.calls, []);
  const again = await fixture({ storage });
  assert.deepEqual(again.calls, ['a']);
  assert.equal(again.view.active.name, 'Receiver');
  await again.outputs.change(again.view.choices[0]);
  assert.deepEqual(again.calls, ['a', '']);
  assert.deepEqual((await fixture({ storage })).calls, []);
});

test('native picker handles cancellation, grants, and failed scans without losing the active speaker', async () => {
  const state = await fixture({
    devices: {
      selectAudioOutput: async () => ({
        ...receiver,
        deviceId: 'b',
        label: 'Headphones',
      }),
    },
  });
  assert.equal(state.view.canPick, true);
  await state.outputs.change();
  assert.equal(state.view.active.id, 'b');
  state.devices.selectAudioOutput = async () => {
    throw new DOMException('Cancelled', 'NotAllowedError');
  };
  await state.outputs.change();
  assert.deepEqual(state.calls, ['b']);
  assert.deepEqual(state.messages, []);
  state.devices.enumerateDevices = async () => {
    throw new Error('Not visible');
  };
  await state.outputs.refresh();
  assert.equal(state.view.active.id, 'b');
});

test('a rejected saved output leaves the player on default and permits retry', async () => {
  const storage = memory();
  const first = await fixture({ storage });
  await first.outputs.change(first.view.choices[1]);
  const audio = {
    setSinkId: async () => {
      throw new Error('Unavailable');
    },
  };
  const restored = await fixture({ storage, audio });
  assert.equal(restored.view.active.id, '');
  assert.equal(restored.view.busy, false);
  assert.match(restored.messages[0], /system default/);
  audio.setSinkId = async () => {};
  await restored.outputs.change(restored.view.choices[1]);
  assert.equal(restored.view.active.id, 'a');
  audio.setSinkId = async () => {
    throw new Error('Failed');
  };
  await restored.outputs.change(restored.view.choices[0]);
  assert.equal(restored.view.active.id, 'a');
  assert.match(restored.messages[1], /Could not switch/);
});

test('stale scans and pending selections cannot override newer devices or a transport handoff', async () => {
  const state = await fixture({
    devices: { selectAudioOutput: async () => receiver },
  });
  const pending = Promise.withResolvers();
  state.devices.enumerateDevices = () => pending.promise;
  const scan = state.outputs.refresh();
  state.devices.enumerateDevices = async () => [];
  state.devices.dispatchEvent(new globalThis.Event('devicechange'));
  pending.resolve([receiver]);
  await scan;
  assert.equal(state.view.choices.length, 1);
  state.devices.enumerateDevices = async () => [receiver];
  state.devices.dispatchEvent(new globalThis.Event('devicechange'));
  await tick();
  assert.equal(state.view.choices.length, 2);
  const selection = state.outputs.change();
  const last = state.view;
  state.outputs.destroy();
  await selection;
  state.devices.dispatchEvent(new globalThis.Event('devicechange'));
  await tick();
  assert.equal(state.view, last);
  assert.deepEqual(state.calls, []);
});

async function discoveryFixture(overrides = {}) {
  const requests = [];
  const devices = {
    enumerateDevices: async () => [],
    getUserMedia: async (constraints) => {
      requests.push(constraints);
      throw new DOMException('Declined', 'NotAllowedError');
    },
    ...overrides.devices,
  };
  const state = await fixture({ ...overrides, devices });
  return { state, requests };
}

test('discovery never uses a microphone when there is a native picker or a visible speaker', async () => {
  for (const devices of [
    { selectAudioOutput: async () => receiver },
    { enumerateDevices: async () => [receiver] },
  ]) {
    const { state, requests } = await discoveryFixture({ devices });
    await state.outputs.discover();
    assert.deepEqual(requests, []);
  }
});

test('permission changes update discovery without requesting or repeatedly prompting', async () => {
  const permission = new globalThis.EventTarget();
  permission.state = 'denied';
  const { state, requests } = await discoveryFixture({
    permissions: { query: async () => permission },
  });
  await state.outputs.discover();
  assert.equal(state.view.discovery, 'denied');
  assert.deepEqual(requests, []);
  permission.state = 'prompt';
  permission.dispatchEvent(new globalThis.Event('change'));
  assert.equal(state.view.discovery, 'prompt');
  await state.outputs.discover();
  await state.outputs.discover();
  assert.equal(state.view.discovery, 'denied');
  assert.deepEqual(requests, [{ audio: true }]);
  permission.state = 'granted';
  permission.dispatchEvent(new globalThis.Event('change'));
  await state.outputs.discover();
  assert.equal(requests.length, 1);
});

test('pending discovery cannot keep microphone tracks alive or update a different player', async () => {
  const stream = Promise.withResolvers();
  let calls = 0;
  const { state } = await discoveryFixture({
    permissions: {
      query: async () => {
        throw new TypeError('Unsupported permission');
      },
    },
    devices: {
      getUserMedia: () => {
        calls++;
        return stream.promise;
      },
    },
  });
  const pending = state.outputs.discover();
  await state.outputs.discover();
  assert.equal(calls, 1);
  assert.equal(state.view.discovery, 'pending');
  const lastView = state.view;
  state.outputs.destroy();
  let stopped = 0;
  stream.resolve({
    getTracks: () => [1, 2].map(() => ({ stop: () => stopped++ })),
  });
  await pending;
  assert.equal(stopped, 2);
  assert.equal(state.view, lastView);
});
