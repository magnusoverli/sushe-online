/**
 * The #1 celebration: golden rays, screen flashes, three waves of
 * fireworks, confetti bursts and accompanying sounds (~10 seconds).
 */
import { playFireworkSound, playNote } from './reveal-audio.js';
import { triggerConfettiBurst } from './reveal-effects.js';

const randomItem = (items) => items[Math.floor(Math.random() * items.length)];

const CELEBRATION_COLORS = [
  '#fbbf24',
  '#f59e0b',
  '#dc2626',
  '#22c55e',
  '#3b82f6',
  '#a855f7',
  '#ec4899',
  '#14b8a6',
];
const GOLD_COLORS = ['#fbbf24', '#f59e0b', '#fcd34d', '#fef3c7'];
const EXPLOSION_SOUND_DELAY_MS = 600;

/** Firework explosion particles (plus a second ring for big bursts). */
function explodeFirework(container, explodeX, explodeY, color, colors, big) {
  const baseCount = big ? 35 : 20;
  const particleCount = baseCount + Math.floor(Math.random() * (big ? 20 : 15));

  for (let i = 0; i < particleCount; i++) {
    const particle = document.createElement('div');
    particle.className = 'firework-particle';
    particle.style.left = explodeX + '%';
    particle.style.top = explodeY + '%';

    const particleColor = big ? randomItem(colors) : color;
    particle.style.background = particleColor;
    particle.style.boxShadow =
      '0 0 ' + (big ? '10px 4px ' : '6px 2px ') + particleColor;
    if (big) {
      particle.style.width = '6px';
      particle.style.height = '6px';
    }

    // Circular explosion pattern with a little gravity
    const angle = (i / particleCount) * Math.PI * 2 + Math.random() * 0.3;
    const distance = (big ? 120 : 80) + Math.random() * (big ? 120 : 80);
    const px = Math.cos(angle) * distance;
    const py = Math.sin(angle) * distance + (big ? 50 : 30);

    particle.style.setProperty('--px', px + 'px');
    particle.style.setProperty('--py', py + 'px');
    particle.style.setProperty(
      '--particle-duration',
      (big ? 1.5 : 1) + Math.random() * (big ? 0.8 : 0.5) + 's'
    );
    particle.style.animationDelay = Math.random() * 0.15 + 's';

    container.appendChild(particle);
    requestAnimationFrame(() => particle.classList.add('active'));
    setTimeout(() => particle.remove(), big ? 2500 : 1800);
  }

  if (!big) return;
  setTimeout(() => {
    for (let j = 0; j < 20; j++) {
      const particle = document.createElement('div');
      particle.className = 'firework-particle';
      particle.style.left = explodeX + '%';
      particle.style.top = explodeY + '%';
      const ringColor = randomItem(colors);
      particle.style.background = ringColor;
      particle.style.boxShadow = '0 0 8px 3px ' + ringColor;

      const angle = (j / 20) * Math.PI * 2;
      const distance = 60 + Math.random() * 60;
      particle.style.setProperty('--px', Math.cos(angle) * distance + 'px');
      particle.style.setProperty(
        '--py',
        Math.sin(angle) * distance + 40 + 'px'
      );
      particle.style.setProperty('--particle-duration', '1.2s');

      container.appendChild(particle);
      requestAnimationFrame(() => particle.classList.add('active'));
      setTimeout(() => particle.remove(), 1500);
    }
  }, 150);
}

/** Launch one firework with a sparkle trail; `big` for finale fireworks. */
function launchFirework(container, launch) {
  const {
    startX,
    startY,
    explodeY,
    launchHeight,
    colors,
    big = false,
  } = launch;
  const color = randomItem(colors);

  const firework = document.createElement('div');
  firework.className = 'firework';
  firework.style.left = startX + '%';
  firework.style.top = startY + '%';
  firework.style.background = color;
  firework.style.boxShadow = '0 0 ' + (big ? '12px 5px ' : '8px 3px ') + color;
  firework.style.width = big ? '8px' : '6px';
  firework.style.height = big ? '8px' : '6px';
  firework.style.setProperty('--launch-height', '-' + launchHeight + 'px');
  firework.style.setProperty(
    '--launch-duration',
    0.6 + Math.random() * 0.3 + 's'
  );
  container.appendChild(firework);

  const trailInterval = setInterval(
    () => {
      const sparkle = document.createElement('div');
      sparkle.className = 'sparkle-trail';
      sparkle.style.left = firework.getBoundingClientRect().left + 'px';
      sparkle.style.top = firework.getBoundingClientRect().top + 'px';
      sparkle.style.color = color;
      if (big) {
        sparkle.style.width = '5px';
        sparkle.style.height = '5px';
      }
      container.appendChild(sparkle);
      requestAnimationFrame(() => sparkle.classList.add('active'));
      setTimeout(() => sparkle.remove(), 600);
    },
    big ? 40 : 50
  );

  requestAnimationFrame(() => firework.classList.add('launching'));

  const launchDuration =
    parseFloat(firework.style.getPropertyValue('--launch-duration')) * 1000;
  setTimeout(() => {
    clearInterval(trailInterval);
    firework.classList.remove('launching');
    firework.classList.add('exploding');
    explodeFirework(container, startX, explodeY, color, colors, big);
    setTimeout(() => firework.remove(), 100);
  }, launchDuration);
}

/**
 * One wave of fireworks launched from the bottom of the screen.
 * @param {object} wave
 */
function launchWave(container, wave) {
  const { xs, startMs, stepMs, jitterMs, minHeight, heightRange, colors } =
    wave;
  xs.forEach((x, i) => {
    const delay = startMs + i * stepMs + Math.random() * jitterMs;
    const launchHeight = minHeight + Math.random() * heightRange;
    const explodeY = 100 - (launchHeight / window.innerHeight) * 100;

    setTimeout(() => {
      launchFirework(container, {
        startX: x,
        startY: 100,
        explodeY,
        launchHeight,
        colors,
        big: wave.big,
      });
      setTimeout(() => {
        playFireworkSound();
        if (wave.big) playNote(50, 0.3, 'triangle', 0.2, 0); // bass boom
      }, EXPLOSION_SOUND_DELAY_MS);
    }, delay);
  });
}

const FIREWORK_WAVES = [
  // Wave 1: initial burst
  {
    xs: [20, 80, 35, 65, 15, 85, 50, 45],
    startMs: 0,
    stepMs: 150,
    jitterMs: 100,
    minHeight: 280,
    heightRange: 180,
    colors: CELEBRATION_COLORS,
    big: false,
  },
  // Wave 2: second burst at 1.5s
  {
    xs: [25, 75, 40, 60, 10, 90],
    startMs: 1500,
    stepMs: 180,
    jitterMs: 120,
    minHeight: 300,
    heightRange: 200,
    colors: GOLD_COLORS,
    big: false,
  },
  // Wave 3: big golden finale at 3s
  {
    xs: [30, 70, 50, 50],
    startMs: 3000,
    stepMs: 250,
    jitterMs: 100,
    minHeight: 350,
    heightRange: 150,
    colors: GOLD_COLORS,
    big: true,
  },
];

export function triggerCelebration() {
  // Golden rays (10 seconds)
  const rays = document.createElement('div');
  rays.className = 'golden-rays';
  document.body.appendChild(rays);
  setTimeout(() => rays.remove(), 10000);

  // Three screen flashes
  for (let f = 0; f < 3; f++) {
    setTimeout(() => {
      const flash = document.createElement('div');
      flash.className = 'screen-flash';
      flash.style.animationDuration = 1.5 - f * 0.3 + 's';
      document.body.appendChild(flash);
      setTimeout(() => flash.remove(), 1500);
    }, f * 800);
  }

  const fireworksContainer = document.createElement('div');
  fireworksContainer.className = 'fireworks-container';
  document.body.appendChild(fireworksContainer);

  FIREWORK_WAVES.forEach((wave) => launchWave(fireworksContainer, wave));

  // Confetti bursts during the first five seconds
  for (let burst = 0; burst < 5; burst++) {
    setTimeout(() => {
      triggerConfettiBurst(CELEBRATION_COLORS, burst === 4 ? 80 : 50);
    }, burst * 1000);
  }

  // Gold confetti bursts lasting until ~10 seconds
  [3500, 5000, 6500, 8000, 9000].forEach((time, i) => {
    setTimeout(() => {
      triggerConfettiBurst(GOLD_COLORS, 40 + i * 10);
      playFireworkSound();
      if (i % 2 === 0) {
        playNote(60 + i * 10, 0.2, 'triangle', 0.15, 0);
      }
    }, time);
  });

  // Extra finale fireworks at 7s and 9s
  [7000, 9000].forEach((time, idx) => {
    setTimeout(() => {
      launchFirework(fireworksContainer, {
        startX: 30 + idx * 40,
        startY: 100,
        explodeY: 30,
        launchHeight: 400,
        colors: GOLD_COLORS,
        big: true,
      });
      setTimeout(() => {
        playFireworkSound();
        playNote(50, 0.3, 'triangle', 0.2, 0);
      }, EXPLOSION_SOUND_DELAY_MS);
    }, time);
  });

  setTimeout(() => fireworksContainer.remove(), 11000);
}
