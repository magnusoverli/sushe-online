// Static TrueType instances for jsPDF, from google/fonts (OFL, see
// public/pdf-fonts-OFL.txt). Cormorant Garamond 600 uses lining figures;
// Inter and JetBrains Mono use weight 480. Vite fingerprints each file.
export const serif = 'CormorantGaramond';
export const sans = 'Inter';
export const mono = 'JetBrainsMono';
const faces = [
  [serif, new URL('./fonts/CormorantGaramond.ttf', import.meta.url)],
  [sans, new URL('./fonts/Inter.ttf', import.meta.url)],
  [mono, new URL('./fonts/JetBrainsMono.ttf', import.meta.url)],
];

async function fetchFont(url) {
  const response = await fetch(url);
  if (!response.ok)
    throw new Error(`PDF font unavailable (${response.status})`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = '';
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return binary;
}

export async function installFonts(doc, loadFont = fetchFont) {
  const files = await Promise.all(faces.map(([, url]) => loadFont(url)));
  faces.forEach(([family], i) => {
    const file = `${family}.ttf`;
    doc.addFileToVFS(file, files[i]);
    doc.addFont(file, family, 'normal');
  });
}

export const ink = '#f7f6f3';
export const body = '#dae0e8';
export const muted = '#b0bac8';
export const ice = '#bed4e8';
export const accent = '#c0d0e0';

function clean(value) {
  return String(value ?? '')
    .normalize()
    .replace(/\s+/g, ' ')
    .trim();
}

// Preserve the complete value for copying even when its visual representation
// needs an ellipsis or a script outside the three embedded fonts.
function actualText(doc, value, draw) {
  let hex = 'FEFF';
  for (let i = 0; i < value.length; i++) {
    hex += value.charCodeAt(i).toString(16).padStart(4, '0');
  }
  doc.internal.write(`/Span << /ActualText <${hex}> >> BDC`);
  draw();
  doc.internal.write('EMC');
}

// jsPDF silently drops unmapped glyphs. Let the browser shape only these
// exceptional runs, retaining a selectable text span in the PDF.
function systemText(doc, value, x, y, { size, color, width }) {
  const scale = 3;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `${size * scale}px sans-serif`;
  ctx.font = font;
  const length = Math.min(width, ctx.measureText(value).width / scale + 2);
  canvas.width = Math.ceil(length * scale);
  canvas.height = Math.ceil(size * 1.6 * scale);
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.fillText(value, 0, size * scale, canvas.width);
  actualText(doc, value, () => {
    // PDF text scaling persists across text blocks unless explicitly restored.
    doc.saveGraphicsState();
    doc.text('M', x, y, {
      renderingMode: 'invisible',
      horizontalScale: length / doc.getTextWidth('M'),
    });
    doc.restoreGraphicsState();
    doc.addImage(canvas, 'PNG', x, y - size, length, canvas.height / scale);
  });
  return length;
}

function shorten(value, fits) {
  const chars = Array.from(value);
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(chars.slice(0, mid).join('') + '…')) low = mid;
    else high = mid - 1;
  }
  return chars.slice(0, low).join('').trimEnd() + '…';
}

export function createTypography(doc) {
  function select(value, font, size) {
    doc.setFontSize(size);
    for (const family of new Set([font, sans])) {
      doc.setFont(family, 'normal');
      const face = doc.getFont().metadata;
      if (
        Array.from(value).every((c) => face.characterToGlyph(c.codePointAt(0)))
      )
        return true;
    }
    return false;
  }

  function text(input, x, y, options = {}) {
    const value = clean(input);
    if (!value) return 0;
    const {
      font = sans,
      size = 9,
      color = ink,
      width = Infinity,
      align = 0,
      tracking = 0,
      minSize = size * 0.8,
    } = options;
    if (!select(value, font, size))
      return systemText(doc, value, x, y, { size, color, width });
    const measure = (s) => doc.getTextWidth(s) + tracking * (s.length - 1);
    if (measure(value) > width) {
      doc.setFontSize(Math.max(minSize, (size * width) / measure(value)));
    }
    const line =
      measure(value) > width + 0.01
        ? shorten(value, (s) => measure(s) <= width)
        : value;
    const length = measure(line);
    doc.setTextColor(color);
    const draw = () =>
      doc.text(line, x - align * length, y, { charSpace: tracking });
    if (line === value) draw();
    else actualText(doc, value, draw);
    return length;
  }

  function label(value, x, y, size = 7.5, color = accent) {
    return text(value.toUpperCase(), x, y, {
      size,
      color,
      tracking: size * 0.17,
    });
  }

  function albumLines(input, width) {
    const value = clean(input) || 'Unknown Album';
    if (!select(value, serif, 15) || doc.getTextWidth(value) <= width)
      return [value];
    // Break near the centre so the second line doesn't end up with one word.
    const middle = Math.floor(value.length / 2);
    const before = value.lastIndexOf(' ', middle);
    const after = value.indexOf(' ', middle);
    const split =
      before < 0 || (after > 0 && after - middle < middle - before)
        ? after
        : before;
    if (split < 0) return [value.slice(0, middle), value.slice(middle)];
    return [value.slice(0, split), value.slice(split + 1)];
  }
  return { text, label, albumLines };
}
