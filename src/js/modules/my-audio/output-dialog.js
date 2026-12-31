import { mountDialog } from '../dialog-mount.js';
import { createModal } from '../modal-factory.js';

export function openOutputDialog(onAllow) {
  const element = mountDialog({
    id: 'audioOutputDiscovery',
    size: 'sm',
    eyebrow: 'My Audio',
    title: 'Discover audio outputs',
    body: `
      <p class="dialog-text">Your browser may need microphone access to list speakers, headphones and network audio devices.</p>
      <p class="dialog-text-quiet">SuShe will briefly activate the microphone, then release it immediately. SuShe won’t record, save or send any audio.</p>`,
    hint: 'Esc to cancel',
    footer: `
      <button type="button" class="btn-modal-cancel" data-dialog-close>Cancel</button>
      <button type="button" class="btn-primary">Allow discovery</button>`,
  });
  const modal = createModal({
    element,
    backdrop: element,
    dialog: element.querySelector('.dialog'),
    initialFocus: '.btn-modal-cancel',
    onClose: () => element.remove(),
  });
  modal.addListener(element.querySelector('.btn-primary'), 'click', (event) => {
    event.stopPropagation();
    modal.close();
    onAllow();
  });
  modal.open();
  return modal;
}
