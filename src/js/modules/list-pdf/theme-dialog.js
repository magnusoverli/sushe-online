import { createModal } from '../modal-factory.js';
import {
  dialogChoice,
  dialogOverlayClasses,
  dialogPanel,
} from '../../../../utils/dialog-shell.mjs';

// Keep the picker independent of jsPDF so closing it costs no font or list fetches.
export function choosePDFTheme() {
  return new Promise((resolve) => {
    const element = document.createElement('div');
    const options = { id: 'pdfThemeDialog', size: 'sm' };
    element.id = options.id;
    element.className = dialogOverlayClasses(options);
    element.innerHTML = dialogPanel({
      ...options,
      title: 'Download as PDF',
      bodyClass: 'dialog-choices',
      body: `
        ${dialogChoice('pdf-dark', 'Dark', 'Graphite background for screens', 'fas fa-desktop')}
        ${dialogChoice('pdf-light', 'Light', 'White background for printing', 'fas fa-print')}`,
    });
    document.body.appendChild(element);
    let selection = null;
    const modal = createModal({
      element,
      backdrop: element,
      dialog: element.querySelector('.dialog'),
      initialFocus: '#pdf-dark',
      onClose() {
        element.remove();
        resolve(selection);
      },
    });
    for (const theme of ['dark', 'light']) {
      modal.addListener(element.querySelector(`#pdf-${theme}`), 'click', () => {
        selection = theme;
        modal.close();
      });
    }
    modal.open();
  });
}
