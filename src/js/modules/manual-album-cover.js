const MAX_BYTES = 5 * 1024 * 1024;

function validateCover(file) {
  if (file.size > MAX_BYTES) return 'Image file size must be at most 5MB';
  if (!file.size || !file.type.startsWith('image/'))
    return 'Please select a valid image file';
  return null;
}

async function decodeCover(file) {
  const image = new Image();
  image.alt = 'Cover preview';
  image.src = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  await image.decode();
  return image;
}

/** Commit a replacement to both the input and preview only after it decodes. */
export function createManualCover({
  input,
  zone,
  showToast,
  decode = decodeCover,
  createTransfer = () => new globalThis.DataTransfer(),
}) {
  let selected = null;
  let generation = 0;

  function setFile(file) {
    const transfer = createTransfer();
    if (file) transfer.items.add(file);
    input.files = transfer.files;
    selected = file;
  }

  async function replace(file) {
    const request = ++generation;
    input.setCustomValidity('');
    if (!file) return;
    const error = validateCover(file);
    if (error) {
      showToast(error, 'error');
      return;
    }
    input.setCustomValidity('Wait for the cover image to load');
    try {
      const image = await decode(file);
      if (request !== generation) return;
      setFile(file);
      zone.replaceChildren(image);
    } catch {
      if (request === generation)
        showToast('Please select a valid image file', 'error');
    } finally {
      if (request === generation) input.setCustomValidity('');
    }
  }

  input.onchange = () => {
    // The picker has already replaced the FileList, unlike a drop.
    const file = input.files[0];
    setFile(selected);
    return replace(file);
  };
  zone.addEventListener('dragover', (event) => {
    event.preventDefault();
    zone.classList.add('is-dragover');
  });
  zone.addEventListener('dragleave', () =>
    zone.classList.remove('is-dragover')
  );
  zone.addEventListener('drop', (event) => {
    event.preventDefault();
    zone.classList.remove('is-dragover');
    const file = event.dataTransfer?.files[0];
    if (file) return replace(file);
  });

  function reset() {
    generation++;
    selected = null;
    input.value = '';
    input.setCustomValidity('');
    zone.classList.remove('is-dragover');
  }

  return { reset };
}
