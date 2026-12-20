const LIST_COVER_CSS_PIXELS = 80;
const THUMBNAIL_PIXELS = 128;

export function listCoverSource(
  thumb,
  full,
  density = globalThis.devicePixelRatio || 1
) {
  if (density * LIST_COVER_CSS_PIXELS > THUMBNAIL_PIXELS && full) return full;
  return thumb || full || null;
}
