import { jsPDF } from 'jspdf';
import {
  isCompleteReleaseDate,
  normalizeCalendarDate,
} from '../../../../utils/release-date.mjs';
import { isYearMismatch } from '../../utils/date-utils.js';
import { createPage, COVER, pad, PER_PAGE } from './page.js';
import { paletteFor } from './palette.js';
import { createTypography, installFonts, mono, serif } from './typography.js';

const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const STATUS_OFFSET = 7.5;

function releaseDate(value, format) {
  const date = String(value || '').trim();
  const iso = normalizeCalendarDate(date, format);
  if (!isCompleteReleaseDate(iso)) return date;
  const [year, month, day] = iso.split('-');
  const monthYear = `${months[Number(month) - 1]} ${year}`;
  return /^\d{4}-\d{2}$/.test(date) ? monthYear : `${day} ${monthYear}`;
}

// A 42pt cover needs only 175 pixels at 300 dpi. Decode one at a time to
// keep large lists from holding every full-resolution bitmap in memory.
async function coverJPEG(album) {
  let source;
  if (
    album.cover_image &&
    /^(jpe?g|png|webp|gif)$/i.test(album.cover_image_format)
  ) {
    source = `data:image/${album.cover_image_format};base64,${album.cover_image}`;
  } else if (
    /^\/api\/albums\/[^/\\?#]+\/cover(?:\?|$)/.test(album.cover_image_url)
  ) {
    // Revealed results carry a same-origin thumbnail URL instead of bytes.
    source = album.cover_image_url;
  } else return null;
  const image = new Image();
  image.src = source;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.round((COVER * 300) / 72);
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.9);
}

async function drawCover({ doc, page, loadCover }, album, cy) {
  const x = page.columns.cover;
  const y = cy - COVER / 2;
  try {
    const jpeg = await loadCover(album);
    if (jpeg) {
      doc.addImage(jpeg, 'JPEG', x, y, COVER, COVER);
      return;
    }
  } catch {
    // A broken image should never prevent the rest of the list downloading.
  }
  page.placeholder(x, y);
}

function disqualification({ page, type, colors }, album, y) {
  const { title: x, right } = page.columns;
  type.label('Disqualified', x, y, 6.75, colors.disqualified);
  if (!album.disqualification_reason) return;
  page.line(x + 70, y - 5.8, x + 70, y + 1.2, colors.divider);
  type.text(album.disqualification_reason, x + 79, y, {
    color: colors.reason,
    size: 8.4,
    width: right - x - 79,
  });
}

function identity(ctx, album, cy) {
  const { page, type } = ctx;
  const { title: x, release } = page.columns;
  const width = release - x - 12;
  const lines = type.albumLines(album.album, width);
  const wrapped = lines.length > 1;
  const excluded = album.is_disqualified === true;
  const base = cy - (excluded ? STATUS_OFFSET : 0);
  lines.forEach((line, i) => {
    type.text(line, x - 0.5, base - 1.6 + (wrapped ? -8.2 + i * 15 : 0), {
      font: serif,
      size: wrapped ? 14 : 15,
      width,
    });
  });
  type.text(album.artist || 'Unknown Artist', x, base + (wrapped ? 20 : 13), {
    size: 9.7,
    color: ctx.colors.body,
    width,
  });
  if (excluded) disqualification(ctx, album, cy + 23);
}

function details({ page, type, list, colors }, album, cy) {
  const { release, genre, right } = page.columns;
  const date = releaseDate(album.release_date, list.dateFormat);
  const color = isYearMismatch(album.release_date, Number(list.year))
    ? colors.mismatch
    : colors.numbers;
  const width = genre - release - 12;
  type.text(date, release, cy + (album.country ? -2.2 : 3), {
    font: mono,
    size: 9.35,
    width,
    color,
  });
  type.text(album.country, release, cy + (date ? 12.7 : 3), {
    size: 9.25,
    width,
    color: colors.muted,
  });
  const genres = [album.genre_1, album.genre_2].filter((g) => g && g !== '-');
  genres.forEach((value, i) => {
    type.text(value, genre, cy + (genres.length === 1 ? 3 : i ? 12.7 : -2.2), {
      width: right - genre,
      color: i ? colors.muted : colors.body,
      size: 9.15,
    });
  });
}

async function drawAlbums(ctx, start) {
  const { page, list, type, top, step } = ctx;
  const albums = list.albums.slice(start, start + PER_PAGE);
  for (const [index, album] of albums.entries()) {
    const y = top + index * step;
    const cy = y + step / 2;
    if (index) page.separator(y);
    if (page.ranked) {
      const position = start + index + 1;
      const rank = list.isAggregate ? (album.rank ?? position) : position;
      type.text(pad(rank), page.columns.cover - 18, cy + 4.2, {
        font: mono,
        size: 12,
        width: 26,
        color: ctx.colors.numbers,
        align: 0.5,
      });
    }
    await drawCover(ctx, album, cy);
    identity(ctx, album, cy);
    details(
      ctx,
      album,
      album.is_disqualified === true ? cy - STATUS_OFFSET : cy
    );
  }
  page.finish(top + albums.length * step);
}

function createDocument() {
  return new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
    compress: true,
    putOnlyUsedFonts: true,
    precision: 3,
  });
}

export async function createListPDF(
  list,
  {
    loadFont,
    loadCover = coverJPEG,
    now = new Date(),
    doc = createDocument(),
  } = {}
) {
  await installFonts(doc, loadFont);
  const colors = paletteFor(list.theme);
  const type = createTypography(doc, colors);
  const page = createPage(doc, type, list, colors);
  const total = Math.max(1, Math.ceil(list.albums.length / PER_PAGE));
  const date = `${pad(now.getDate())} ${months[now.getMonth()]} ${now.getFullYear()}`;
  for (let number = 1; number <= total; number++) {
    if (number > 1) doc.addPage();
    const { top, step } = page.frame(number, total, date);
    await drawAlbums(
      { doc, page, type, list, colors, loadCover, top, step },
      (number - 1) * PER_PAGE
    );
  }
  return doc;
}
