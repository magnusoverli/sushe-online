import { mono, serif } from './typography.js';

// Graphite layout. All coordinates and font sizes are PDF points.
export const PER_PAGE = 10;
export const COVER = 42;
const MARGIN = 34;
const FOOTER = 788;
export const pad = (n) => String(n).padStart(2, '0');

export function createPage(doc, { text, label }, list, colors) {
  const { accent, body, muted } = colors;
  const width = doc.internal.pageSize.getWidth();
  const center = width / 2;
  const right = width - MARGIN;
  const ranked = list.isMain || list.isAggregate;
  const cover = MARGIN + (ranked ? 30 : 0);
  const columns = {
    cover,
    title: cover + COVER + 12,
    release: 332,
    genre: 450,
    right,
  };

  function line(x, y, x2, y2, color = accent) {
    doc.setDrawColor(color).setLineWidth(0.55).line(x, y, x2, y2);
  }

  function gem(x, y, w = 1.5, h = 2.25, solid = true) {
    doc.setDrawColor(accent).setFillColor(accent).setLineWidth(0.62);
    doc.lines(
      [
        [w, -h],
        [w, h],
        [-w, h],
        [-w, -h],
      ],
      x - w,
      y,
      [1, 1],
      solid ? 'F' : 'S',
      true
    );
  }

  function listMark(y) {
    const x = MARGIN + 5;
    if (!list.isMain) return gem(x, y, 3.7, 5.6, false);
    doc.setDrawColor(accent).setLineWidth(0.65);
    doc.lines(
      [
        [5, 2.9],
        [0, 5.8],
        [-5, 2.9],
        [-5, -2.9],
        [0, -5.8],
        [5, -2.9],
      ],
      x,
      y - 5.8,
      [1, 1],
      'S',
      true
    );
    line(x, y - 5.8, x, y + 5.8);
    line(x - 5, y - 2.9, x + 5, y + 2.9);
    line(x - 5, y + 2.9, x + 5, y - 2.9);
  }

  function logo(size, y) {
    const x = right - size * 2.8;
    text('S·U·S·H·E', x, y, {
      font: serif,
      size,
      align: 0.5,
      tracking: size * 0.2,
    });
    const k = size / 26;
    const base = y + size * 0.42;
    for (const d of [-k, k]) {
      line(x + 8 * d, base, x + 48 * d, base, muted);
      line(x + 14 * d, base, x + 18 * d, base - 4 * k, muted);
      line(x + 10 * d, base, x + 14 * d, base + 4 * k, muted);
    }
    gem(x, base, 3 * k, 5 * k, false);
  }

  function rule(y, span, thorns = false) {
    for (const side of [-1, 1]) {
      const edge = center + span * side;
      line(center + 8 * side, y, edge, y);
      if (thorns) {
        for (const [offset, dy] of [
          [18, -4],
          [28, 4],
          [38, -4],
        ]) {
          const x = edge - offset * side;
          line(x, y, x + 5 * side, y + dy);
        }
      }
    }
    gem(center, y, 3.2, span > 100 ? 5.8 : 4.8, false);
  }

  function firstHeader() {
    listMark(29);
    const start = MARGIN + 18;
    let x = start;
    if (list.isMain) {
      label('Main list', start, 31.7);
      gem(start + 64, 29);
      x += 78;
    } else if (list.isAggregate && list.participantCount) {
      const n = list.participantCount;
      x += label(`${n} list${n === 1 ? '' : 's'}`, start, 31.7) + 28;
      gem(x - 14, 29);
    }
    const count = list.albums.length;
    const end = x + label(`${count} album${count === 1 ? '' : 's'}`, x, 31.7);
    if (list.username) {
      gem(end + 14, 29);
      text(`@${list.username}`, end + 27, 32, {
        font: mono,
        color: body,
        width: right - end - 145,
      });
    }
    logo(17, 33);
    text(list.name, MARGIN - 1, 84, {
      font: serif,
      size: 44,
      minSize: 20,
      width: right - MARGIN - (list.year ? 120 : 0),
    });
    if (list.year)
      text(list.year, right, 84, {
        font: serif,
        size: 44,
        color: accent,
        align: 1,
        tracking: 1,
      });
    rule(101, center - MARGIN, true);
    return 134;
  }

  function runningHeader() {
    listMark(32);
    const x = MARGIN + 19;
    const end =
      x +
      text(list.name, x, 39, {
        font: serif,
        size: 24,
        minSize: 14,
        width: right - x - 185,
      });
    if (list.year) {
      gem(end + 14, 32, 1.9, 3);
      text(list.year, end + 28, 39, {
        font: serif,
        size: 23,
        color: accent,
        tracking: 0.45,
      });
    }
    logo(15, 35);
    rule(55, center - MARGIN, true);
    return 86;
  }

  function frame(page, total, date) {
    if (colors.background) {
      doc
        .setFillColor(colors.background)
        .rect(0, 0, width, doc.internal.pageSize.getHeight(), 'F');
    }
    const top = page === 1 ? firstHeader() : runningHeader();
    if (ranked) label('Rank', MARGIN, top - 11);
    label('Album  /  Artist', columns.title, top - 11);
    label('Released  /  Origin', columns.release, top - 11);
    label('Genre', columns.genre, top - 11);
    if (colors.rows)
      doc.setFillColor(colors.rows).rect(0, top, width, FOOTER - top, 'F');
    label('Exported', MARGIN, 818, 7);
    text(date, MARGIN + 56, 818, { font: mono, color: body, size: 8.6 });
    rule(815, 42);
    text(`${pad(page)}  /  ${pad(total)}`, right, 818, {
      font: mono,
      color: body,
      align: 1,
    });
    const step = (FOOTER - top) / PER_PAGE;
    return { top, step };
  }

  function placeholder(x, y) {
    const cx = x + COVER / 2;
    const cy = y + COVER / 2;
    doc
      .setFillColor(colors.placeholder)
      .setDrawColor(colors.border)
      .setLineWidth(0.5);
    doc.rect(x, y, COVER, COVER, 'FD');
    text('S', cx, cy + 4, {
      font: serif,
      size: 19.5,
      align: 0.5,
      color: accent,
    });
    for (const d of [-1, 1]) {
      line(cx + 3 * d, cy + 9, cx + 11 * d, cy + 9, muted);
      line(cx + 7 * d, cy + 9, cx + 9 * d, cy + 7, muted);
    }
    gem(cx, cy + 9, 1.05, 1.85, false);
  }

  function finish(y) {
    if (y < FOOTER - 1) {
      separator(y);
      rule(y + 32, 65, true);
    }
  }

  function separator(y) {
    line(MARGIN, y, right, y, colors.separator);
  }
  return { frame, columns, ranked, placeholder, separator, finish, line };
}
