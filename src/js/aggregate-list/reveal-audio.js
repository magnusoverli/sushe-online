/**
 * Retro 8-bit sound effects for the aggregate list reveal (Web Audio API).
 */

let audioCtx = null;

function getAudioContext() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

/** Play a single 8-bit style note. */
export function playNote(frequency, duration, type, volume, delay) {
  const ctx = getAudioContext();
  const startTime = ctx.currentTime + (delay || 0);

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type || 'square';
  osc.frequency.setValueAtTime(frequency, startTime);

  gain.gain.setValueAtTime(0, startTime);
  gain.gain.linearRampToValueAtTime(volume || 0.15, startTime + 0.01);
  gain.gain.linearRampToValueAtTime(
    volume || 0.15,
    startTime + duration - 0.02
  );
  gain.gain.linearRampToValueAtTime(0, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + duration);
}

/** Drum roll that builds with intensity (1 = #1 position). */
export function playDrumRoll(intensity) {
  const baseFreq = 80 + (6 - intensity) * 20;
  const speed = 0.08 - (6 - intensity) * 0.01;
  const count = 6 + (6 - intensity) * 2;

  for (let i = 0; i < count; i++) {
    playNote(baseFreq + Math.random() * 20, 0.05, 'triangle', 0.1, i * speed);
  }
}

/** Coin/power-up sound for positions 5-2. */
export function playCoinSound(rank) {
  const baseFreq = 400 + (5 - rank) * 100;
  playNote(baseFreq, 0.1, 'square', 0.12, 0);
  playNote(baseFreq * 1.5, 0.15, 'square', 0.1, 0.08);
}

const FANFARE_NOTES = [
  // Opening flourish
  { f: 392, d: 0.1, t: 0 }, // G4
  { f: 523, d: 0.1, t: 0.1 }, // C5
  { f: 659, d: 0.1, t: 0.2 }, // E5
  { f: 784, d: 0.15, t: 0.3 }, // G5
  { f: 1047, d: 0.2, t: 0.45 }, // C6
  { f: 988, d: 0.1, t: 0.65 }, // B5
  { f: 1047, d: 0.4, t: 0.75 }, // C6 (held)

  // Secondary melody
  { f: 659, d: 0.1, t: 1.2 }, // E5
  { f: 784, d: 0.1, t: 1.3 }, // G5
  { f: 1047, d: 0.1, t: 1.4 }, // C6
  { f: 1175, d: 0.15, t: 1.5 }, // D6
  { f: 1319, d: 0.3, t: 1.65 }, // E6

  // Final triumphant notes
  { f: 1047, d: 0.15, t: 2.0 }, // C6
  { f: 1175, d: 0.15, t: 2.15 }, // D6
  { f: 1319, d: 0.5, t: 2.3 }, // E6 (finale)
];

/** Victory fanfare for #1. */
export function playVictoryFanfare() {
  FANFARE_NOTES.forEach((n) => {
    playNote(n.f, n.d, 'square', 0.12, n.t);
    playNote(n.f * 0.5, n.d, 'triangle', 0.06, n.t); // harmony
  });

  // Bass drum hits
  [0, 0.45, 1.2, 2.0, 2.3].forEach((t) => {
    playNote(60, 0.15, 'triangle', 0.15, t);
  });

  // Shimmer at the end
  for (let i = 0; i < 8; i++) {
    playNote(1319 + i * 50, 0.08, 'sine', 0.04, 2.5 + i * 0.05);
  }
}

/** Firework explosion: a filtered white-noise burst. */
export function playFireworkSound() {
  const ctx = getAudioContext();
  const now = ctx.currentTime;

  const bufferSize = ctx.sampleRate * 0.3;
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 2);
  }

  const noise = ctx.createBufferSource();
  noise.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(3000, now);
  filter.frequency.exponentialRampToValueAtTime(200, now + 0.3);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.15, now);
  gain.gain.exponentialRampToValueAtTime(0.01, now + 0.3);

  noise.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  noise.start(now);
  noise.stop(now + 0.3);
}
