/**
 * Line icons of the Gothic Precision interface: thin strokes on a 24px
 * grid, coloured with currentColor. Server-rendered chrome (header, sidebar
 * actions, footer player) uses these; album rows keep the icon font.
 */

const ICON_PATHS = {
  more: '<path d="M12 2l2 2-2 2-2-2zM12 10l2 2-2 2-2-2zM12 18l2 2-2 2-2-2z"/>',
  pen: '<path d="M4 20l4-1L20 7l-3-3L5 16zM14 7l3 3"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  out: '<path d="M10 4H4v16h6M9 12h12m-5-5 5 5-5 5"/>',
  years:
    '<path d="M3 5h18v16H3zM3 10h18M8 2v6M16 2v6M12 13l2.5 2.5L12 18l-2.5-2.5z"/>',
  people:
    '<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 6 0 0 1 14 0M15 5a3.5 3.5 0 0 1 0 7M17 14a6 6 0 0 1 5 6"/>',
  disc: '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="2"/><path d="M5.5 12A6.5 6.5 0 0 1 12 5.5M18.5 12a6.5 6.5 0 0 1-6.5 6.5"/>',
  send: '<path d="M2 11L21 3l-4 18-7-6zM10 15L21 3M10 15v6l3-3.5"/>',
  database:
    '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0"/>',
  admin:
    '<path d="M12 2.5l8 3v5.5c0 4-3 7.8-8 10.5C7 18.8 4 15 4 11V5.5zM9 11l3-3 3 3-3 3z"/>',
  listening: '<path d="M3 10v4m4.5-8v12M12 3v18m4.5-13v8M21 10v4"/>',
  services:
    '<path d="M8 17V6l12-3v11M8 10l12-3"/><ellipse cx="5.25" cy="17.5" rx="2.9" ry="2.5"/><ellipse cx="17" cy="14.5" rx="3" ry="2.5"/>',
  account:
    '<circle cx="12" cy="7.5" r="3.75"/><path d="M4.5 20v-1a6 5 0 0 1 6-5h3a6 5 0 0 1 6 5v1"/>',
  sliders:
    '<path d="M3 6H21M3 12H21M3 18H21"/>' +
    '<path class="g-icon-cutout" d="M8 4L10 6L8 8L6 6Z M16 10L18 12L16 14L14 12Z M10 16L12 18L10 20L8 18Z"/>',
  x: '<path d="M6 6L18 18M18 6L6 18"/>',
  // The header's glyphs sit inside hexagon buttons (.g-btn-hex), so they
  // are drawn bare, like the list head's Columns and ⋮ icons.
  about: '<path d="M12 3L13.5 5L12 7L10.5 5Z M10 10.5H12V19.5M9.5 19.5H14.5"/>',
  settings:
    '<circle cx="12" cy="12" r="2.8"/>' +
    '<path d="M8.8 6.4L9.8 3.7H14.2L15.2 6.4L18.1 5.9L20.3 9.8L18.4 12L20.3 14.2L18.1 18.1L15.2 17.6L14.2 20.3H9.8L8.8 17.6L5.9 18.1L3.7 14.2L5.6 12L3.7 9.8L5.9 5.9Z"/>',
  search:
    '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.2 15.2L20.5 20.5"/>',
  collapse: '<path d="M15 5L8 12L15 19M20 5V19"/>',
  plus: '<path d="M12 4V20M4 12H20"/>',
  collection: '<path d="M3 7H21V20H3Z M6 4H18"/>',
  import: '<path d="M12 3V14M7 9L12 14L17 9M4 15V20H20V15"/>',
  prev: '<path d="M5 4V20M19 4L8 12L19 20Z"/>',
  next: '<path d="M19 4V20M5 4L16 12L5 20Z"/>',
  play: '<path d="M7 4L19 12L7 20Z"/>',
  pause: '<path d="M9 4V20M15 4V20"/>',
  volume:
    '<path d="M4 9H8L13 5V19L8 15H4Z M16.5 9Q18.5 12 16.5 15 M19 6.5Q23 12 19 17.5"/>',
  device: '<path d="M7 2H17V22H7Z M11 18.5H13"/>',
  chevronDown: '<path d="M6 9L12 15L18 9"/>',
  menu: '<path d="M4 6H20M4 12H20M4 18H20"/>',
  back: '<path d="M15 5L8 12L15 19"/>',
};

/**
 * @param {keyof typeof ICON_PATHS} name
 * @param {Object} [options]
 * @param {number} [options.size=18]
 * @param {number} [options.stroke=1.2]
 * @param {string} [options.className]
 */
function gothicIcon(name, { size = 18, stroke = 1.2, className = '' } = {}) {
  const paths = ICON_PATHS[name];
  if (!paths) throw new Error(`Unknown gothic icon: ${name}`);
  const classes = ['g-icon', className].filter(Boolean).join(' ');
  return (
    `<svg class="${classes}" aria-hidden="true" focusable="false" width="${size}" height="${size}" ` +
    `viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}">${paths}</svg>`
  );
}

module.exports = { gothicIcon, GOTHIC_ICON_NAMES: Object.keys(ICON_PATHS) };
