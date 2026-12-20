const MAX_BYTES = 5 * 1024 * 1024;

export function validateCover(file) {
  if (file.size > MAX_BYTES) return 'Image file size must be at most 5 MB';
  if (!file.size || !file.type.startsWith('image/'))
    return 'Please select a valid image file';
  return null;
}

const MAX_COVER_EDGE = 512;

// Let the server generate both sizes from the original. Rasterize other
// browser formats locally so they still work without a matching server codec.
export function getUploadCover(image, dataUrl) {
  const type = /^data:image\/(jpeg|png|webp);base64,/i.exec(dataUrl);
  if (type) {
    return {
      base64: dataUrl.slice(type[0].length),
      format: type[1].toUpperCase(),
    };
  }
  const scale = Math.min(
    1,
    MAX_COVER_EDGE / Math.max(image.width, image.height)
  );
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return { base64: canvas.toDataURL('image/png').split(',')[1], format: 'PNG' };
}

export async function decodeCover(file) {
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
