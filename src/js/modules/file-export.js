export const LIST_DOWNLOADS = [
  { format: 'json', icon: 'fa-file-code' },
  { format: 'pdf', icon: 'fa-file-pdf' },
  { format: 'csv', icon: 'fa-file-csv' },
];

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function escapeCSVField(value) {
  const str = String(value ?? '');
  return /[,"\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}
