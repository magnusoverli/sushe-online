import { createOutputDiscovery } from './output-discovery.js';

const SYSTEM = { id: '', name: 'System default' };

function output(device, fallback = 'Selected speaker') {
  return !device.deviceId || device.deviceId === 'default'
    ? SYSTEM
    : { id: device.deviceId, name: device.label || fallback };
}

function availableOutputs(devices) {
  const outputs = new Map([[SYSTEM.id, SYSTEM]]);
  for (const device of devices) {
    if (device.kind !== 'audiooutput') continue;
    const item = output(device, 'Speaker ' + outputs.size);
    outputs.set(item.id, item);
  }
  return outputs;
}

function preference(userId, storage) {
  const key = 'sushe.audioOutput.' + userId;
  return (id) => {
    if (!userId) return;
    try {
      const store = storage ?? window.localStorage;
      if (id === undefined) return store.getItem(key);
      if (id) store.setItem(key, id);
      else store.removeItem(key);
    } catch {
      // Routing still works when the browser blocks storage.
    }
  };
}

// Only this transport's media element changes output.
export function createAudioOutputs({
  audio,
  devices = navigator.mediaDevices,
  permissions = navigator.permissions,
  userId,
  storage,
  render,
  notify,
}) {
  const canPick = typeof devices?.selectAudioOutput === 'function';
  if (
    typeof audio.setSinkId !== 'function' ||
    !(canPick || devices?.enumerateDevices)
  )
    return null;

  const preferred = preference(userId, storage);
  let active = SYSTEM;
  let outputs = availableOutputs([]);
  let revision = 0;
  let busy = false;
  let destroyed = false;

  const discovery = canPick
    ? null
    : createOutputDiscovery({
        devices,
        permissions,
        onChange() {
          update();
          if (discovery.state !== 'pending') refresh();
        },
      });

  function update() {
    if (destroyed) return;
    const choices = new Map(outputs);
    // A native picker can grant a device before enumeration includes it.
    choices.set(active.id, active);
    render({
      choices: [...choices.values()],
      active,
      canPick,
      busy,
      discovery: discovery?.state,
    });
  }

  async function refresh() {
    if (destroyed || busy || !devices.enumerateDevices) return;
    const request = ++revision;
    let list;
    try {
      list = await devices.enumerateDevices();
    } catch {
      // A failed scan is not evidence that the playing device disappeared.
      return;
    }
    if (request !== revision) return;
    const wasListed = outputs.has(active.id);
    outputs = availableOutputs(list);
    if (wasListed && !outputs.has(active.id)) {
      await change(SYSTEM, 'disconnect');
      return;
    }
    active = outputs.get(active.id) ?? active;
    update();
  }

  async function change(target, reason = 'user') {
    if (busy || destroyed) return;
    revision++;
    busy = true;
    update();
    try {
      if (!target) {
        const device = await devices.selectAudioOutput();
        if (destroyed) return;
        target = output(device);
      }
      if (active.id !== target.id) await audio.setSinkId(target.id);
      if (destroyed) return;
      active = target;
      if (reason === 'user') preferred(active.id);
      if (reason === 'disconnect')
        notify('Output disconnected. Using system default.', 'info');
    } catch (error) {
      if (
        destroyed ||
        (!target && ['NotAllowedError', 'AbortError'].includes(error.name))
      )
        return;
      if (reason === 'restore')
        notify('Saved output unavailable. Using system default.', 'info');
      else notify('Could not switch audio output.', 'error');
    } finally {
      busy = false;
      update();
      if (reason !== 'disconnect') refresh();
    }
  }

  devices.addEventListener?.('devicechange', refresh);
  const saved = preferred();
  const ready = saved
    ? change({ id: saved, name: 'Saved speaker' }, 'restore')
    : null;
  if (!saved) {
    update();
    refresh();
  }

  return {
    ready,
    discover() {
      if (!busy && outputs.size === 1 && !active.id)
        return discovery?.request();
    },
    change,
    refresh,
    destroy() {
      destroyed = true;
      discovery?.destroy();
      revision++;
      devices.removeEventListener?.('devicechange', refresh);
    },
  };
}
