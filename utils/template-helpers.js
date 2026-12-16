const { escapeHtml } = require('./escape-html');
const { dialogShell } = require('./dialog-shell.mjs');

function createAssetHelper(assetVersion, options = {}) {
  const hashedAssets = options.hashedAssets || {};
  return (assetPath) => {
    const hashedAsset =
      typeof hashedAssets === 'function'
        ? hashedAssets(assetPath)
        : hashedAssets[assetPath];

    return hashedAsset || `${assetPath}?v=${assetVersion}`;
  };
}

function safeJsonStringify(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

/**
 * A server-rendered modal in the shared dialog shell, hidden until opened.
 * See utils/dialog-shell.mjs for the options.
 */
function modalShell(options) {
  return dialogShell(options);
}

function menuItem({
  id,
  icon,
  label,
  hoverColor = 'hover:text-white',
  hasSubmenu = false,
  hidden = false,
  iconColor = '',
  action = '',
}) {
  const hiddenClass = hidden ? 'hidden ' : '';
  const actionAttr = action ? ` data-action="${action}"` : '';
  const iconColorClass = iconColor ? ` ${iconColor}` : '';

  if (hasSubmenu) {
    return `<button id="${id}" class="${hiddenClass}w-full flex items-center justify-between px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 ${hoverColor} transition-colors whitespace-nowrap relative">
      <span><i class="fas ${icon} ctx-menu-icon${iconColorClass}"></i>${label}</span>
      <i class="fas fa-chevron-right text-xs text-gray-500 ml-4"></i>
    </button>`;
  }

  return `<button id="${id}"${actionAttr} class="${hiddenClass}ctx-menu-item ${hoverColor}">
      <i class="fas ${icon} ctx-menu-icon${iconColorClass}"></i>${label}
    </button>`;
}

function formatDate(date, format = 'MM/DD/YYYY') {
  if (!date) return '';
  const locale = format === 'DD/MM/YYYY' ? 'en-GB' : 'en-US';
  return new Date(date).toLocaleDateString(locale);
}

function formatDateTime(date, hour12, format = 'MM/DD/YYYY') {
  if (!date) return '';
  const locale = format === 'DD/MM/YYYY' ? 'en-GB' : 'en-US';
  /** @type {Intl.DateTimeFormatOptions} */
  const options = {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12,
  };
  return new Date(date).toLocaleString(locale, options);
}

module.exports = {
  createAssetHelper,
  escapeHtml,
  safeJsonStringify,
  modalShell,
  menuItem,
  formatDate,
  formatDateTime,
};
