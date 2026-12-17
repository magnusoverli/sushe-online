/**
 * Line icons of the Gothic Precision interface: thin strokes on a 24px
 * grid, coloured with currentColor. Server-rendered chrome (header, sidebar
 * actions, footer player) uses these; album rows keep the icon font.
 */

// The hexagon the header icons sit in; .g-icon-frame tints it like a button
// outline (src/styles/gothic/components.css).
const HEX_FRAME =
  '<path class="g-icon-frame" d="M12 2L20.7 7V17L12 22L3.3 17V7Z"/>';

const ICON_PATHS = {
  sliders:
    '<path d="M3 6H21M3 12H21M3 18H21"/>' +
    '<path class="g-icon-cutout" d="M8 4L10 6L8 8L6 6Z M16 10L18 12L16 14L14 12Z M10 16L12 18L10 20L8 18Z"/>',
  x: '<path d="M6 6L18 18M18 6L6 18"/>',
  about: `${HEX_FRAME}<path d="M12 11V17M12 7.5V8.5"/>`,
  settings: `${HEX_FRAME}<circle cx="12" cy="12" r="3.2"/>`,
  search: `${HEX_FRAME}<circle cx="11.2" cy="11.2" r="3.6"/><path d="M13.8 13.8L16.6 16.6"/>`,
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
