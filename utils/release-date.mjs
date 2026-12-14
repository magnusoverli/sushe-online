// Explicit month precision is required for both sidebar visibility and grouping.
// Do not let Date infer January from a year, or roll an invalid day into March.
export function releaseDay(value, year, format) {
  const date = String(value || '').trim();
  const partial = date.match(/^(\d{1,2})\/(\d{4})$/);
  const input = partial ? `${partial[2]}-${partial[1].padStart(2, '0')}` : date;
  const iso = normalizeCalendarDate(input, format);
  if (!iso.startsWith(`${year}-`)) return null;
  const parsed = new Date(iso);
  return Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().startsWith(iso)
    ? iso
    : null;
}

export function normalizeCalendarDate(date, format) {
  if (/^\d{4}-\d{2}$/.test(date)) return `${date}-01`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;

  const parts = date.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!parts) return '';
  const [, first, second, year] = parts;
  const dayFirst =
    Number(first) > 12 || (Number(second) <= 12 && format === 'DD/MM/YYYY');
  const [day, month] = dayFirst ? [first, second] : [second, first];
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}
