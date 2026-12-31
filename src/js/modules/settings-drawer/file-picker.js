import { formatFileSize } from '../transfer-progress.js';

// Keep the native input over the whole surface for keyboard, touch and file drops.
export function renderFilePicker({
  id,
  label,
  accept,
  hint,
  multiple = false,
}) {
  return `<div class="settings-file">
    <label for="${id}" class="settings-label">${label}</label>
    <div class="settings-file-picker">
      <input id="${id}" type="file" accept="${accept}" ${multiple ? 'multiple' : 'required'}
        aria-describedby="${id}Hint ${id}Selection">
      <i class="fas fa-upload" aria-hidden="true"></i>
      <div class="settings-file-info">
        <div class="settings-file-prompt">Drop ${multiple ? 'files' : 'a backup'} here</div>
        <div id="${id}Selection" class="settings-file-selection" role="status"></div>
        <span id="${id}Hint" class="settings-datum">${hint}</span>
      </div>
      <span class="settings-button g-btn-outline" aria-hidden="true">
        <span class="settings-file-choose">${multiple ? 'Choose files' : 'Choose backup'}</span>
        <span class="settings-file-change">Change ${multiple ? 'files' : 'file'}</span>
      </span>
    </div>
  </div>`;
}

export function bindFilePicker(input, onChange) {
  const picker = input.parentElement;
  const selection = picker.querySelector('.settings-file-selection');
  function update(files) {
    const bytes = files.reduce((total, file) => total + file.size, 0);
    const name = files.length === 1 ? files[0].name : `${files.length} files`;
    selection.textContent = files.length
      ? `${name} · ${formatFileSize(bytes)}`
      : '';
    return onChange(files);
  }

  input.addEventListener('change', () => update(Array.from(input.files)));
  input.addEventListener('dragover', (event) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = input.disabled ? 'none' : 'copy';
    if (!input.disabled) picker.classList.add('dragging');
  });
  input.addEventListener('dragleave', () =>
    picker.classList.remove('dragging')
  );
  input.addEventListener('drop', (event) => {
    picker.classList.remove('dragging');
    event.preventDefault();
    const { files } = event.dataTransfer;
    if (input.disabled || !files.length) return;
    // Never silently use the first of several backups or keep an old selection.
    if (!input.multiple && files.length > 1) input.value = '';
    else input.files = files;
    return update(Array.from(files));
  });
}
