// Some browsers hide speakers until the site has microphone permission.
// Checking the permission state is passive. Only an explicit confirmation
// in the output menu may call request().
export function createOutputDiscovery({ devices, permissions, onChange }) {
  if (typeof devices.getUserMedia !== 'function') return null;

  let state = 'prompt';
  let permission;
  let destroyed = false;

  function syncPermission() {
    if (destroyed || state === 'pending' || state === permission.state) return;
    state = permission.state;
    onChange();
  }

  async function watchPermission() {
    try {
      permission = await permissions?.query({ name: 'microphone' });
    } catch {
      // Browsers may support media capture without this permission descriptor.
      return;
    }
    if (!permission || destroyed) return;
    permission.addEventListener?.('change', syncPermission);
    syncPermission();
  }

  async function request() {
    if (destroyed || state !== 'prompt') return;
    state = 'pending';
    onChange();
    try {
      const stream = await devices.getUserMedia({ audio: true });
      // Release even after a player handoff, before any asynchronous scan.
      for (const track of stream.getTracks()) track.stop();
      state = 'granted';
    } catch (error) {
      state = ['NotAllowedError', 'SecurityError'].includes(error.name)
        ? 'denied'
        : 'unavailable';
    }
    if (!destroyed) onChange();
  }

  watchPermission();
  return {
    request,
    get state() {
      return state;
    },
    destroy() {
      destroyed = true;
      permission?.removeEventListener?.('change', syncPermission);
    },
  };
}
