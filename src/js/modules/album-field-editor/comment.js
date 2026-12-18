export function mountComment(shell, { title, draft, attachEmojiAutocomplete }) {
  const { root, place, close } = shell;
  root.classList.add('af-comment');
  root.insertAdjacentHTML(
    'beforeend',
    `
    <textarea rows="5" aria-label="${title}"></textarea>
    <div class="dialog-foot">
      <span class="dialog-hint">Shift + Enter for new line</span>
      <button type="button" class="btn-modal-cancel" data-cancel>Cancel</button>
      <button type="button" class="btn-primary">Save</button>
    </div>`
  );
  const textarea = root.querySelector('textarea');
  const saveButton = root.querySelector('.btn-primary');
  textarea.value = draft.value;
  const detach = attachEmojiAutocomplete(textarea);
  function resize() {
    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight + 2}px`;
    place();
  }
  async function save() {
    if (draft.saving) return;
    textarea.readOnly = true;
    saveButton.disabled = true;
    const saved = await draft.save();
    if (!root.isConnected) return;
    if (saved) return close(true);
    textarea.readOnly = false;
    saveButton.disabled = false;
    textarea.focus();
  }
  textarea.addEventListener('input', () => {
    draft.update(textarea.value);
    resize();
  });
  textarea.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    void save();
  });
  saveButton.addEventListener('click', save);
  resize();
  textarea.focus({ preventScroll: true });
  textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  return detach;
}
