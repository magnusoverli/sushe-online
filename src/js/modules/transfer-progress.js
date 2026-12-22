const MEBIBYTE = 1024 * 1024;
const formatSize = (bytes) => `${(bytes / MEBIBYTE).toFixed(1)} MiB`;

// Native <progress> supplies accessible determinate/indeterminate semantics.
// Byte counts stay out of a live region to avoid announcing every network event.
export function createTransferProgress({ bar, text, action, percentText }) {
  function waiting(message) {
    bar?.removeAttribute('value');
    if (percentText) percentText.textContent = '';
    text.textContent = message;
  }

  function update({ loaded, total }) {
    const hasTotal = Number.isFinite(total) && total > 0 && loaded <= total;
    if (hasTotal) {
      const percent = Math.min(100, Math.floor((loaded / total) * 100));
      if (bar) bar.value = percent;
      const amount = `${formatSize(loaded)} / ${formatSize(total)}`;
      if (percentText) percentText.textContent = `${percent}%`;
      text.textContent = percentText
        ? amount
        : `${action}... ${percent}% (${amount})`;
    } else {
      waiting(
        percentText ? formatSize(loaded) : `${action}... ${formatSize(loaded)}`
      );
    }
  }

  function complete(message) {
    if (bar) bar.value = 100;
    if (percentText) percentText.textContent = '100%';
    text.textContent = message;
  }

  return { waiting, update, complete };
}
