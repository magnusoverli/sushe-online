const { expect } = require('@playwright/test');
const { readFile } = require('node:fs/promises');
const { inflateSync } = require('node:zlib');

async function downloadPDF(page, theme, filename) {
  const dialog = page.getByRole('dialog', { name: 'Download as PDF' });
  const ready = page.waitForEvent('download');
  await dialog.getByRole('button', { name: theme }).click();
  await expect(dialog).toBeHidden();
  const file = await ready;
  expect(file.suggestedFilename()).toBe(filename);
  const pdf = await readFile(await file.path(), 'latin1');
  expect(pdf.startsWith('%PDF-')).toBe(true);
  // jsPDF writes the first page's compressed drawing commands first. Only
  // Graphite paints full-width rectangles behind the header and album rows.
  const stream = pdf.slice(pdf.indexOf('stream\n') + 'stream\n'.length);
  const commands = inflateSync(Buffer.from(stream, 'latin1')).toString();
  expect(commands.includes(' re\nf\n')).toBe(theme === 'Dark');
  return pdf;
}

module.exports = { downloadPDF };
