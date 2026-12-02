/**
 * Pre-reveal view: locked placeholder cards plus admin confirmation status.
 */
import { escapeHtml } from '../modules/html-utils.js';
import { placeholderCardHtml } from './cards.js';

const PLACEHOLDER_DELAY_STEP_MS = 30;
const PLACEHOLDER_DELAY_MAX_MS = 300;

/**
 * Ranks for the placeholder cards, one entry per album. Uses the real rank
 * structure (ties repeat a rank) when available, else 1..totalAlbums.
 */
export function placeholderRanks(totalAlbums, rankDistribution = {}) {
  if (totalAlbums <= 0) return [];
  const ranks = Object.keys(rankDistribution)
    .map((rank) => parseInt(rank, 10))
    .sort((a, b) => a - b);
  if (ranks.length === 0) {
    return Array.from({ length: totalAlbums }, (_, i) => i + 1);
  }
  return ranks.flatMap((rank) => Array(rankDistribution[rank]).fill(rank));
}

function placeholdersHtml(status) {
  const ranks = placeholderRanks(
    status.totalAlbums || 0,
    status.rankDistribution || {}
  );
  if (ranks.length === 0) {
    return '<div class="text-center py-8 text-gray-500">No main lists submitted yet.</div>';
  }
  return ranks
    .map((rank, cardIndex) =>
      placeholderCardHtml(
        rank,
        Math.min(
          cardIndex * PLACEHOLDER_DELAY_STEP_MS,
          PLACEHOLDER_DELAY_MAX_MS
        )
      )
    )
    .join('');
}

function confirmationsHtml(status) {
  const confirmed = status.confirmations
    .map(
      (c) =>
        `<div class="flex items-center gap-2 text-green-400"><i class="fas fa-check-circle"></i><span>${escapeHtml(c.username)}</span><span class="text-gray-500 text-sm">${new Date(c.confirmedAt).toLocaleString()}</span></div>`
    )
    .join('');
  const pendingCount = status.requiredConfirmations - status.confirmationCount;
  const pending =
    pendingCount > 0
      ? `<div class="flex items-center gap-2 text-gray-500"><i class="far fa-circle"></i><span>Awaiting ${pendingCount} more confirmation${pendingCount !== 1 ? 's' : ''}</span></div>`
      : '';
  return confirmed + pending;
}

export function renderPendingReveal(container, status) {
  container.innerHTML =
    '<div class="mb-6 text-center">' +
    `<p class="text-gray-400 text-sm"><i class="fas fa-lock mr-2"></i>Awaiting reveal (${status.confirmationCount}/${status.requiredConfirmations} confirmations)</p>` +
    '</div>' +
    `<div class="space-y-3">${placeholdersHtml(status)}</div>` +
    '<div class="mt-8 pt-6 border-t border-gray-700/50 text-center">' +
    '<div class="inline-block text-left">' +
    '<p class="text-sm text-gray-500 uppercase tracking-wide mb-2">Admin Confirmations</p>' +
    `<div class="space-y-1">${confirmationsHtml(status)}</div>` +
    '</div>' +
    '</div>';
}
