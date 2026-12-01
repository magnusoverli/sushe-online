// Keep the existing placeholder for missing art. Where a failed request also
// uses that placeholder, replace only the failed image (the modal may be reused).
export function showCoverImage(
  container,
  src,
  alt,
  className,
  fallbackOnError = false
) {
  if (!src) return;
  const image = document.createElement('img');
  const placeholder = container.firstElementChild;
  if (fallbackOnError && placeholder) {
    image.addEventListener('error', () => image.replaceWith(placeholder), {
      once: true,
    });
  }
  image.alt = alt;
  image.className = className;
  image.src = src;
  container.replaceChildren(image);
}
