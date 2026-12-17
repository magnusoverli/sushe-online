import { downloadBlob, escapeCSVField, LIST_DOWNLOADS } from './file-export.js';
import { choosePDFTheme } from './list-pdf/theme-dialog.js';

export const AOTY_TITLE = 'Album of the Year';

// Keep aggregate ranks (including ties) and totals. Individual ballots are
// unnecessary for a downloadable list and aren't part of the export.
function exportAlbum(album) {
  return {
    rank: album.rank,
    artist: album.artist,
    album: album.album,
    album_id: album.albumId,
    release_date: album.releaseDate,
    country: album.country,
    genre_1: album.genre1,
    genre_2: album.genre2,
    points: album.totalPoints,
    voter_count: album.voterCount,
    average_position: album.averagePosition,
    highest_position: album.highestPosition,
    lowest_position: album.lowestPosition,
    cover_image_url: album.coverImage,
  };
}

function spreadsheetCell(value) {
  // Artist and album names are free text, never spreadsheet formulas.
  const formula = typeof value === 'string' && /^\s*[=+@-]/.test(value);
  return escapeCSVField(formula ? `'${value}` : value);
}

function buildCSV(albums) {
  const fields = Object.keys(exportAlbum({})).filter(
    (key) => key !== 'cover_image_url'
  );
  const rows = albums.map((album) =>
    fields.map((key) => spreadsheetCell(album[key])).join(',')
  );
  return [fields.join(','), ...rows].join('\r\n');
}

function validYear(year) {
  return Number.isInteger(year) && /^\d{4}$/.test(String(year));
}

export function createAotyActions({
  apiCall,
  showToast,
  save = downloadBlob,
  chooseTheme = choosePDFTheme,
  loadPDF = () => import('./list-pdf/document.js'),
  copy = (url) => navigator.clipboard.writeText(url),
  origin = globalThis.location?.origin,
} = {}) {
  async function copyLink(year) {
    if (!validYear(year)) return;
    try {
      await copy(`${origin}/aggregate-list/${year}`);
      showToast('Link copied!', 'success');
    } catch {
      showToast(
        'Could not copy the link. Check clipboard permissions.',
        'error'
      );
    }
  }

  // Always export the official result, independent of the current selection
  // and any contributor filters applied to the on-screen list.
  async function loadYear(year) {
    const result = await apiCall(`/api/aggregate-list/${year}`);
    const data = result?.data;
    if (
      result?.revealed !== true ||
      !Array.isArray(data?.albums) ||
      Number(result.year ?? year) !== year ||
      Number(data.year ?? year) !== year
    ) {
      throw new Error('Invalid Album of the Year result');
    }
    return data;
  }

  async function download(year, format) {
    if (
      !validYear(year) ||
      !LIST_DOWNLOADS.some((item) => item.format === format)
    )
      return;
    const filename = `${AOTY_TITLE} ${year}.${format}`;
    try {
      const theme = format === 'pdf' ? await chooseTheme() : null;
      if (format === 'pdf' && !theme) return;
      showToast(`Preparing ${format.toUpperCase()} export...`, 'info', 2000);
      const data = await loadYear(year);
      const albums = data.albums.map(exportAlbum);
      const title = `${AOTY_TITLE} ${year}`;
      if (format === 'pdf') {
        const { createListPDF } = await loadPDF();
        const doc = await createListPDF({
          theme,
          name: AOTY_TITLE,
          year,
          albums,
          isAggregate: true,
          participantCount: data.participantCount,
        });
        doc.save(filename);
      } else if (format === 'csv') {
        save(
          new Blob([buildCSV(albums)], { type: 'text/csv;charset=utf-8' }),
          filename
        );
      } else {
        const _metadata = {
          list_name: title,
          year,
          participant_count: data.participantCount,
          generated_at: data.generatedAt,
        };
        const json = JSON.stringify({ _metadata, albums }, null, 2);
        save(new Blob([json], { type: 'application/json' }), filename);
      }
      showToast('List exported successfully!', 'success');
    } catch {
      showToast(`Could not export ${AOTY_TITLE} ${year}.`, 'error');
    }
  }
  return { copyLink, download };
}
