export function slugifyShortName(value) {
  return normalizeSearchText(value)
    .replace(/[^a-z0-9_+-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

export function normalizeSearchText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/^:+|:+$/g, '')
    .replace(/\s+/g, '_');
}
