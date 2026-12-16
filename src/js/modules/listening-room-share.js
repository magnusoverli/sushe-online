import { createModal } from './modal-factory.js';
import {
  dialogEyebrow,
  dialogOverlayClasses,
  dialogPanel,
} from '../../../utils/dialog-shell.mjs';

const COPIED_DURATION_MS = 2000;

export function listeningRoomSummary({ songCount, leftOut }) {
  const songs =
    songCount === 0
      ? 'No songs yet. Pick tracks in this list; the link always shows the current picks.'
      : `${songCount} ${songCount === 1 ? 'song' : 'songs'}.`;
  const omitted = [];
  if (leftOut.noPick > 0)
    omitted.push(
      `${leftOut.noPick} ${leftOut.noPick === 1 ? 'album' : 'albums'} without a track pick`
    );
  if (leftOut.disqualified > 0)
    omitted.push(
      `${leftOut.disqualified} disqualified ${leftOut.disqualified === 1 ? 'album' : 'albums'}`
    );
  return songs + (omitted.length ? ` Left out: ${omitted.join(', ')}.` : '');
}

export function openListeningRoomShare(share, listId, deps = {}) {
  const {
    doc = document,
    clipboard = navigator.clipboard,
    modalFactory = createModal,
    apiCall,
    showToast,
    showConfirmation,
  } = deps;
  const modal = doc.createElement('div');
  modal.id = 'listeningRoomShareModal';
  const dialog = { id: modal.id, size: 'sm', hidden: false };
  modal.className = dialogOverlayClasses(dialog);
  modal.innerHTML = dialogPanel({
    ...dialog,
    eyebrow: dialogEyebrow('Listening room'),
    title: 'Shared with Doom Room.',
    closeLabel: 'Close share window',
    bodyClass: 'dialog-text-quiet',
    body: `
      <div data-share-details class="flex flex-col gap-4">
        <label class="dialog-field">
          <span class="form-label">Share link</span>
          <input data-share-url type="text" readonly class="form-input-modal">
        </label>
        <p data-share-summary class="dialog-text"></p>
        <p data-share-expiry></p>
        <p>Anyone with this link can see these picks until it expires.</p>
        <p>In Doom Room, open Your playlist → Import list and paste the link.</p>
        <p data-share-status role="status" aria-live="polite"></p>
      </div>`,
    footer: `
      <button type="button" data-stop-sharing class="btn-modal-cancel text-danger mr-auto">Stop sharing</button>
      <button type="button" data-close-share class="btn-modal-cancel">Close</button>
      <button type="button" data-copy-share class="btn-primary">Copy link</button>`,
    hint: false,
  });
  doc.body.appendChild(modal);
  const input = modal.querySelector('[data-share-url]');
  const copyButton = modal.querySelector('[data-copy-share]');
  const stopButton = modal.querySelector('[data-stop-sharing]');
  const details = modal.querySelector('[data-share-details]');
  const status = modal.querySelector('[data-share-status]');
  input.value = share.url;
  modal.querySelector('[data-share-summary]').textContent =
    listeningRoomSummary(share);
  const expiry = new Date(share.expiresAt).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  modal.querySelector('[data-share-expiry]').textContent =
    `Works until ${expiry}. Sharing again restarts the week.`;
  let copiedTimer;
  let suspended = false;
  let stopped = false;

  async function copyLink(automatic = false) {
    try {
      // Called directly in the click handler, before any await/network request,
      // so Safari retains the button tap's clipboard permission.
      await clipboard.writeText(share.url);
      if (!controller.isOpen() || stopped) return;
      status.textContent = 'Link copied';
      copyButton.textContent = 'Copied';
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => {
        copyButton.textContent = 'Copy link';
      }, COPIED_DURATION_MS);
    } catch {
      if (!automatic) showToast("Couldn't copy the link. Try again.", 'error');
    }
  }

  async function stopSharing() {
    // Suspend this dialog while using the existing confirmation dialog, avoiding
    // competing focus traps, Escape handlers and stacked scroll locks.
    suspended = true;
    controller.close();
    try {
      const confirmed = await showConfirmation(
        'Stop sharing',
        'Stop sharing this list? The link stops working right away.',
        '',
        'Stop sharing'
      );
      if (!confirmed) return;
      await apiCall(
        `/api/lists/${encodeURIComponent(listId)}/listening-room-share`,
        { method: 'DELETE' }
      );
      stopped = true;
      details.textContent = 'Sharing stopped. The link no longer works.';
      copyButton.hidden = true;
      stopButton.hidden = true;
    } catch {
      showToast("Couldn't stop sharing. Try again.", 'error');
    } finally {
      suspended = false;
      controller.open();
    }
  }

  const controller = modalFactory({
    element: modal,
    backdrop: modal,
    closeButton: modal.querySelector('[data-close-share]'),
    dialog: modal.querySelector('.dialog'),
    labelledBy: `${modal.id}Title`,
    onOpen: () => {
      if (!stopped) {
        controller.addListener(copyButton, 'click', () => copyLink());
        controller.addListener(stopButton, 'click', stopSharing);
      }
    },
    onClose: () => {
      clearTimeout(copiedTimer);
      copyButton.textContent = 'Copy link';
      if (!suspended) modal.remove();
    },
  });
  controller.open();
  void copyLink(true);
  return controller;
}
