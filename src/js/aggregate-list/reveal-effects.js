/**
 * Per-card visual effects for the aggregate list reveal: ember particles on
 * burning overlays, screen pulses and mini bursts for ranks 5-2, and
 * confetti bursts (also used by the #1 celebration).
 */

const randomItem = (items) => items[Math.floor(Math.random() * items.length)];

// Ember colours get more golden for top positions (intensity 1 = #1).
const EMBER_COLORS = {
  5: ['#7c3aed', '#8b5cf6'], // purple
  4: ['#8b5cf6', '#a78bfa'], // lighter purple
  3: ['#d97706', '#f59e0b'], // bronze/orange
  2: ['#9ca3af', '#d1d5db', '#e5e7eb'], // silver
  1: ['#f59e0b', '#fbbf24', '#fcd34d', '#fef3c7'], // gold
};
const DEFAULT_EMBER_COLORS = ['#f97316'];

/** Random point on the overlay's edge, in percent. */
function randomEdgePosition() {
  switch (Math.floor(Math.random() * 4)) {
    case 0: // top
      return { left: Math.random() * 100, top: 0 };
    case 1: // right
      return { left: 100, top: Math.random() * 100 };
    case 2: // bottom
      return { left: Math.random() * 100, top: 100 };
    default: // left
      return { left: 0, top: Math.random() * 100 };
  }
}

/** Ember particles for an overlay (intensity 1-5, where 1 is #1). */
export function spawnEmbers(overlay, intensity) {
  const container = overlay.querySelector('.ember-container');
  if (!container) return;

  const emberCount = 8 + (6 - intensity) * 6; // #5=8, #4=14, ... #1=32
  const colors = EMBER_COLORS[intensity] || DEFAULT_EMBER_COLORS;

  for (let i = 0; i < emberCount; i++) {
    const ember = document.createElement('div');
    ember.className = 'ember';

    const color = randomItem(colors);
    ember.style.background = color;
    ember.style.boxShadow = '0 0 6px 2px ' + color;

    const { left, top } = randomEdgePosition();
    ember.style.left = left + '%';
    ember.style.top = top + '%';

    // Stagger spawning more and float longer for intense reveals
    const maxDelay = 0.2 + (6 - intensity) * 0.15;
    ember.style.animationDelay = Math.random() * maxDelay + 's';
    ember.style.animationDuration = 1 + (6 - intensity) * 0.2 + 's';

    container.appendChild(ember);
    requestAnimationFrame(() => ember.classList.add('active'));
  }
}

const POSITION_EFFECTS = {
  5: { color: 'rgba(124, 58, 237, 0.15)', duration: 400 }, // subtle purple
  4: { color: 'rgba(139, 92, 246, 0.25)', duration: 500 }, // purple
  3: { color: 'rgba(217, 119, 6, 0.35)', duration: 600 }, // bronze
  2: { color: 'rgba(209, 213, 219, 0.4)', duration: 700 }, // silver
};

/** Mini firework burst in the middle of the screen (ranks 3 and 2). */
function triggerMiniBurst(rank) {
  const colors =
    rank === 2
      ? ['#9ca3af', '#d1d5db', '#e5e7eb']
      : ['#d97706', '#f59e0b', '#fbbf24'];

  const burst = document.createElement('div');
  burst.style.cssText =
    'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);pointer-events:none;z-index:46;';

  const particleCount = rank === 2 ? 15 : 10;
  for (let i = 0; i < particleCount; i++) {
    const particle = document.createElement('div');
    const color = randomItem(colors);
    const angle = (i / particleCount) * Math.PI * 2;
    const distance = 60 + Math.random() * 40;
    const tx = Math.cos(angle) * distance;
    const ty = Math.sin(angle) * distance;

    particle.style.cssText =
      'position:absolute;width:6px;height:6px;border-radius:50%;' +
      'background:' +
      color +
      ';box-shadow:0 0 8px ' +
      color +
      ';' +
      'animation: miniBurstParticle 0.8s ease-out forwards;' +
      '--tx:' +
      tx +
      'px;--ty:' +
      ty +
      'px;';

    burst.appendChild(particle);
  }

  document.body.appendChild(burst);
  setTimeout(() => burst.remove(), 1000);
}

/** Screen pulse (and mini bursts for #3/#2) with intensity building 5 -> 2. */
export function triggerPositionEffect(rank) {
  const effect = POSITION_EFFECTS[rank];
  if (!effect) return;

  const pulse = document.createElement('div');
  pulse.style.cssText =
    'position:fixed;inset:0;pointer-events:none;z-index:45;' +
    'background:radial-gradient(circle at center, ' +
    effect.color +
    ' 0%, transparent 70%);' +
    'animation: positionPulse ' +
    effect.duration +
    'ms ease-out forwards;';
  document.body.appendChild(pulse);
  setTimeout(() => pulse.remove(), effect.duration);

  if (rank <= 3) {
    const burstCount = rank === 2 ? 3 : 2;
    for (let i = 0; i < burstCount; i++) {
      setTimeout(() => triggerMiniBurst(rank), i * 150);
    }
  }
}

/** Confetti burst from the centre of the screen. */
export function triggerConfettiBurst(colors, count) {
  const burst = document.createElement('div');
  burst.className = 'celebration-burst';

  for (let i = 0; i < count; i++) {
    const confetti = document.createElement('div');
    confetti.className = 'confetti';
    confetti.style.background = randomItem(colors);

    const angle = Math.random() * 360 * (Math.PI / 180);
    const distance = 150 + Math.random() * 350;
    const tx = Math.cos(angle) * distance;
    const ty = Math.sin(angle) * distance - 180;

    confetti.style.setProperty('--tx', tx + 'px');
    confetti.style.setProperty('--ty', ty + 'px');
    confetti.style.animationDelay = Math.random() * 0.4 + 's';

    burst.appendChild(confetti);
  }

  document.body.appendChild(burst);
  requestAnimationFrame(() => {
    burst
      .querySelectorAll('.confetti')
      .forEach((c) => c.classList.add('active'));
  });
  setTimeout(() => burst.remove(), 2500);
}
