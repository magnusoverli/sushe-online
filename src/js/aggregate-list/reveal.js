/**
 * First-view "burning" reveal of the aggregate list: cards start covered,
 * and a floating button burns them away phase by phase, bottom to top,
 * with effects and sounds that build towards #1.
 */
import { EMPTY_LIST_HTML, revealCardHtml } from './cards.js';
import { calculateRevealPhases } from './reveal-phases.js';
import {
  playCoinSound,
  playDrumRoll,
  playVictoryFanfare,
} from './reveal-audio.js';
import { spawnEmbers, triggerPositionEffect } from './reveal-effects.js';
import { triggerCelebration } from './reveal-celebration.js';

// Burn animation length per rank, matching the CSS keyframes durations.
const RANK_ANIMATION_MS = {
  1: 2800, // 800ms celebration lead-in + 2s burnAwayDelayed
  2: 1300, // glowBorderSilver
  3: 1100, // glowBorderBronze
  4: 1100, // glowBorderRank4
  5: 1000, // glowBorderRank5
};
const DEFAULT_ANIMATION_MS = 800; // burnAway
const RANK_OVERLAY_CLASS = {
  2: 'silver',
  3: 'bronze',
  4: 'rank-4',
  5: 'rank-5',
};
const STAGGER_MS = 150;
const FIRST_PLACE_LEAD_IN_MS = 800;

/** Ember/effect intensity: 1-5 for the top five, 6 for everything else. */
const intensityFor = (rank) => (rank >= 1 && rank <= 5 ? rank : 6);

function revealFirstPlace(overlay) {
  playVictoryFanfare();
  triggerCelebration();
  spawnEmbers(overlay, 1);
  // Let the celebration play before the card burns away
  setTimeout(() => {
    overlay.classList.add('gold');
    overlay.classList.add('burning');
  }, FIRST_PLACE_LEAD_IN_MS);
}

function revealOverlay(overlay, rank) {
  if (RANK_OVERLAY_CLASS[rank]) overlay.classList.add(RANK_OVERLAY_CLASS[rank]);

  // Sounds only for #3 and #2 (#1 has its own fanfare)
  if (rank === 3 || rank === 2) {
    playDrumRoll(rank);
    setTimeout(() => playCoinSound(rank), 150);
  }

  spawnEmbers(overlay, intensityFor(rank));
  overlay.classList.add('burning');

  if (rank <= 5 && rank >= 2) {
    triggerPositionEffect(rank);
  }
}

/** Overlays for a phase, ordered bottom to top (highest index first). */
function phaseOverlays(container, phase) {
  const wrappers = container.querySelectorAll('.reveal-card-wrapper');
  return phase.indices
    .map((idx) => {
      const overlay = wrappers[idx]?.querySelector('.burn-overlay');
      return overlay
        ? { overlay, rank: parseInt(overlay.dataset.rank, 10), idx }
        : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.idx - a.idx);
}

/**
 * @param {HTMLElement} container
 * @param {{albums: Array}} data
 * @param {{onComplete: () => void}} options - called once everything is revealed
 */
export function renderDramaticReveal(container, data, { onComplete }) {
  if (!data.albums || data.albums.length === 0) {
    container.innerHTML = EMPTY_LIST_HTML;
    return;
  }

  const albums = data.albums;
  const phases = calculateRevealPhases(albums);
  let currentPhase = 0;

  container.innerHTML =
    '<div class="space-y-4">' +
    albums.map((album, index) => revealCardHtml(album, index)).join('') +
    '</div>';

  const buttonContainer = document.createElement('div');
  buttonContainer.className = 'reveal-button-container';
  buttonContainer.innerHTML =
    '<button class="reveal-button"><i class="fas fa-fire mr-2"></i><span>' +
    phases[0].label +
    '</span></button>';
  document.body.appendChild(buttonContainer);

  const button = buttonContainer.querySelector('.reveal-button');
  const buttonText = button.querySelector('span');

  // Start at the bottom: scroll to the last card of the lowest position
  setTimeout(() => {
    const maxRank = Math.max(...albums.map((a) => a.rank));
    const lastCards = container.querySelectorAll(
      '[data-reveal-rank="' + maxRank + '"]'
    );
    if (lastCards.length > 0) {
      lastCards[lastCards.length - 1].scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, 500);

  function finishPhase() {
    currentPhase++;
    if (currentPhase < phases.length) {
      buttonText.textContent = phases[currentPhase].label;
      button.disabled = false;
      return;
    }
    buttonContainer.style.opacity = '0';
    buttonContainer.style.transition = 'opacity 0.5s';
    setTimeout(() => buttonContainer.remove(), 500);
    onComplete();
  }

  function revealPhase() {
    if (currentPhase >= phases.length) return;
    button.disabled = true;

    let maxDuration = 0;
    phaseOverlays(container, phases[currentPhase]).forEach((item, idx) => {
      const delay = idx * STAGGER_MS;
      const animDuration = RANK_ANIMATION_MS[item.rank] || DEFAULT_ANIMATION_MS;
      maxDuration = Math.max(maxDuration, delay + animDuration);

      setTimeout(() => {
        item.overlay
          .closest('.reveal-card-wrapper')
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (item.rank === 1) {
          revealFirstPlace(item.overlay);
        } else {
          revealOverlay(item.overlay, item.rank);
        }
      }, delay);
    });

    setTimeout(finishPhase, maxDuration + 50);
  }

  button.addEventListener('click', revealPhase);
}
