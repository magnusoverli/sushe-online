/**
 * Similar Album Detection Modal
 *
 * Shows a side-by-side comparison when a similar album is detected,
 * allowing users to confirm if it's the same album or a different one.
 */

import { getPlaceholderSvg } from '../utils/html-utils.js';
import { apiCall } from './api-client.js';
import { createModal } from './modal-factory.js';
import { buildDialog } from './dialog-mount.js';
import { dialogEyebrow } from '../../../utils/dialog-shell.mjs';
import { renderComparisonCard } from './album-comparison.js';
import { markAlbumsDistinct } from '../utils/album-api.js';

let modalElement = null;
let modalController = null;
let resolveCallback = null;

/**
 * Check if a similar album exists and show modal if needed
 *
 * Threshold behavior:
 * - >= 98% confidence: Auto-merge silently (no modal shown)
 * - 10-97% confidence: Show modal for user decision
 * - < 10% confidence: Treat as distinct (no modal shown)
 *
 * @param {Object} newAlbum - The album being added { artist, album, album_id?, cover_image? }
 * @param {() => boolean} [isCurrent] - Whether to present the match
 * @returns {Promise<{action: 'use_existing'|'add_new'|'cancelled', album?: Object, autoMerged?: boolean}>}
 */
export async function checkAndPromptSimilar(newAlbum, isCurrent = () => true) {
  try {
    // Call API to check for similar albums
    let data;
    try {
      data = await apiCall('/api/albums/check-similar', {
        method: 'POST',
        body: JSON.stringify({
          artist: newAlbum.artist,
          album: newAlbum.album,
          album_id: newAlbum.album_id || null,
        }),
      });
    } catch (_err) {
      console.warn('Failed to check for similar albums');
      return { action: 'add_new' };
    }

    if (!isCurrent()) return { action: 'cancelled' };
    if (!data.hasSimilar || data.matches.length === 0) {
      return { action: 'add_new' };
    }

    const bestMatch = data.matches[0];

    // Auto-merge for >= 98% confidence matches (skip modal entirely)
    if (data.shouldAutoMerge) {
      console.log(
        `Auto-merging album "${newAlbum.album}" with existing "${bestMatch.album}" (${bestMatch.confidence}% match)`
      );
      return {
        action: 'use_existing',
        album: {
          album_id: bestMatch.album_id,
          artist: bestMatch.artist,
          album: bestMatch.album,
        },
        autoMerged: true,
      };
    }

    // Show modal for 10-97% confidence matches
    const result = await showSimilarAlbumModal(newAlbum, bestMatch);

    return result;
  } catch (err) {
    console.error('Error checking for similar albums:', err);
    return { action: 'add_new' };
  }
}

/**
 * Show the similar album comparison modal
 *
 * @param {Object} newAlbum - Album being added
 * @param {Object} existingMatch - Matched existing album from API
 * @returns {Promise<{action: string, album?: Object}>}
 */
function showSimilarAlbumModal(newAlbum, existingMatch) {
  return new Promise((resolve) => {
    resolveCallback = resolve;

    // Create modal DOM if it doesn't exist
    if (!modalElement) {
      createModalDOM();
    }

    // Populate modal content
    populateModal(newAlbum, existingMatch);

    // Create controller with modal factory (handles escape, backdrop, body overflow)
    modalController = createModal({
      element: modalElement,
      backdrop: modalElement,
      onClose: () => closeModal('cancelled'),
      closeOnEscape: true,
      closeOnBackdrop: true,
      // Accessible dialog: focus trap + focus restore (Escape/backdrop still work)
      label: 'Similar album found',
    });

    // Attach button handlers via controller for automatic cleanup
    modalController.addListener(
      modalElement.querySelector('#similarAlbumSame'),
      'click',
      () => closeModal('use_existing')
    );
    modalController.addListener(
      modalElement.querySelector('#similarAlbumDifferent'),
      'click',
      () => closeModal('add_new_mark_distinct')
    );
    modalController.addListener(
      modalElement.querySelector('#similarAlbumCancel'),
      'click',
      () => closeModal('cancelled')
    );

    modalController.open();
  });
}

function createModalDOM() {
  modalElement = buildDialog({
    id: 'similarAlbumModal',
    size: 'lg',
    hidden: true,
    layer: 'elevated',
    eyebrow: dialogEyebrow('Add album'),
    title: 'Similar album found',
    bodyId: 'similarAlbumComparison',
    body: '',
    footer: `
      <button type="button" id="similarAlbumCancel" class="btn-modal-cancel">Cancel</button>
      <button type="button" id="similarAlbumDifferent" class="btn-secondary">No, different album</button>
      <button type="button" id="similarAlbumSame" class="btn-primary">Yes, merge best</button>
    `,
  });

  document.body.appendChild(modalElement);
}

function populateModal(newAlbum, existingMatch) {
  const container = modalElement.querySelector('#similarAlbumComparison');

  // Get cover image URLs
  const newCoverUrl = newAlbum.cover_image
    ? `data:image/${(newAlbum.cover_image_format || 'jpeg').toLowerCase()};base64,${newAlbum.cover_image}`
    : null;
  const existingCoverUrl = existingMatch.hasCover
    ? `/api/albums/${encodeURIComponent(existingMatch.album_id)}/cover`
    : null;

  const placeholderSvg = getPlaceholderSvg(120);

  // Generate match explanation
  const matchExplanation = generateMatchExplanation(newAlbum, existingMatch);

  container.innerHTML = `
    <div class="grid grid-cols-2 gap-4">
      ${renderComparisonCard({
        album: newAlbum.album,
        artist: newAlbum.artist,
        coverUrl: newCoverUrl,
        placeholderSvg,
        label: 'Adding',
      })}
      ${renderComparisonCard({
        album: existingMatch.album,
        artist: existingMatch.artist,
        coverUrl: existingCoverUrl,
        placeholderSvg,
        label: `Already exists (${existingMatch.confidence}% match)`,
        labelClass: 'text-yellow-500',
        borderClass: 'border-2 border-yellow-600/50',
      })}
    </div>
    
    <div class="dialog-aside">
      <p class="form-label">Why are these similar?</p>
      <p class="dialog-text-quiet">${matchExplanation}</p>
    </div>
    <p class="dialog-text-quiet">
      <strong>Merge best</strong> combines the best metadata from both
      (higher quality cover, more complete dates, etc.) into a single entry.
    </p>
  `;

  // Store match data for later use
  modalElement.dataset.existingAlbumId = existingMatch.album_id;
  modalElement.dataset.existingArtist = existingMatch.artist;
  modalElement.dataset.existingAlbum = existingMatch.album;
  modalElement.dataset.newAlbumId = newAlbum.album_id || '';
}

async function closeModal(action) {
  if (!modalElement) return;

  const existingAlbumId = modalElement.dataset.existingAlbumId;
  const existingArtist = modalElement.dataset.existingArtist;
  const existingAlbum = modalElement.dataset.existingAlbum;
  const newAlbumId = modalElement.dataset.newAlbumId;

  const result = { action };

  if (action === 'use_existing') {
    // Return the existing album's details so the caller can use them
    result.album = {
      album_id: existingAlbumId,
      artist: existingArtist,
      album: existingAlbum,
    };
  } else if (
    action === 'add_new_mark_distinct' &&
    newAlbumId &&
    existingAlbumId
  ) {
    // Mark these two albums as distinct so we don't ask again
    await markAlbumsDistinct(newAlbumId, existingAlbumId);
    result.action = 'add_new';
  } else if (action === 'add_new_mark_distinct') {
    // No album IDs to mark, just proceed with add
    result.action = 'add_new';
  }

  // Resolve before close so the recursive onClose -> closeModal('cancelled') finds
  // resolveCallback already null and becomes a no-op
  if (resolveCallback) {
    resolveCallback(result);
    resolveCallback = null;
  }

  // Now close/cleanup - onClose will call closeModal('cancelled') but resolveCallback
  // is already null so it won't override our result
  if (modalController && modalController.isOpen()) {
    modalController.close();
    modalController = null;
  } else {
    modalElement.classList.add('hidden');
    document.body.style.overflow = '';
  }
}

/**
 * Generate a human-readable explanation of why two albums matched
 * @param {Object} newAlbum - The album being added
 * @param {Object} existingMatch - The matched existing album
 * @returns {string} - HTML explanation
 */
function generateMatchExplanation(newAlbum, existingMatch) {
  const reasons = [];
  const newArtist = (newAlbum.artist || '').toLowerCase().trim();
  const existingArtist = (existingMatch.artist || '').toLowerCase().trim();
  const newAlbumName = (newAlbum.album || '').toLowerCase().trim();
  const existingAlbumName = (existingMatch.album || '').toLowerCase().trim();

  // Check for exact artist match
  if (newArtist === existingArtist) {
    reasons.push('Same artist');
  } else if (
    newArtist.includes(existingArtist) ||
    existingArtist.includes(newArtist)
  ) {
    reasons.push('Similar artist name');
  }

  // Check for exact album title match
  if (newAlbumName === existingAlbumName) {
    reasons.push('Identical album title');
  } else {
    // Check for common variations
    const strippedNew = stripEditionSuffix(newAlbumName);
    const strippedExisting = stripEditionSuffix(existingAlbumName);

    if (strippedNew === strippedExisting) {
      reasons.push('Same album (different edition/version)');
    } else if (
      strippedNew.includes(strippedExisting) ||
      strippedExisting.includes(strippedNew)
    ) {
      reasons.push('Album title contains similar text');
    } else {
      // Check for word overlap
      const newWords = new Set(
        strippedNew.split(/\s+/).filter((w) => w.length > 2)
      );
      const existingWords = new Set(
        strippedExisting.split(/\s+/).filter((w) => w.length > 2)
      );
      const overlap = [...newWords].filter((w) => existingWords.has(w));

      if (overlap.length > 0) {
        reasons.push(`Shared words: "${overlap.join('", "')}"`);
      }
    }
  }

  if (reasons.length === 0) {
    return 'Fuzzy matching detected these might be the same album based on text similarity.';
  }

  return reasons.join(' + ');
}

/**
 * Strip common edition/version suffixes from album names
 * @param {string} albumName - Album name to clean
 * @returns {string} - Cleaned album name
 */
function stripEditionSuffix(albumName) {
  if (!albumName) return '';

  return albumName
    .replace(
      /\s*\(.*?(deluxe|expanded|remaster|edition|anniversary|bonus|special|limited).*?\)/gi,
      ''
    )
    .replace(
      /\s*\[.*?(deluxe|expanded|remaster|edition|anniversary|bonus|special|limited).*?\]/gi,
      ''
    )
    .replace(
      /\s*-\s*(deluxe|expanded|remaster|edition|anniversary|bonus|special|limited).*$/gi,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
}
