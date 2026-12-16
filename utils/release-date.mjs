// Explicit month precision is required for both sidebar visibility and grouping.
// Do not let Date infer January from a year, or roll an invalid day into March.
export function releaseDay(value, year, format) {
  const date = String(value || '').trim();
  const partial = date.match(/^(\d{1,2})\/(\d{4})$/);
  const input = partial ? `${partial[2]}-${partial[1].padStart(2, '0')}` : date;
  const iso = normalizeCalendarDate(input, format);
  return iso.startsWith(`${year}-`) && isCompleteReleaseDate(iso) ? iso : null;
}

const FULL_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isCompleteReleaseDate(iso) {
  if (
    typeof iso !== 'string' ||
    !FULL_DATE.test(iso) ||
    iso.startsWith('0000-')
  )
    return false;
  const parsed = new Date(iso);
  return (
    Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(iso)
  );
}

export function normalizeCalendarDate(date, format) {
  if (/^\d{4}-\d{2}$/.test(date)) return `${date}-01`;
  if (FULL_DATE.test(date)) return date;

  const parts = date.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!parts) return '';
  const [, first, second, year] = parts;
  const dayFirst =
    Number(first) > 12 || (Number(second) <= 12 && format === 'DD/MM/YYYY');
  const [day, month] = dayFirst ? [first, second] : [second, first];
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}
