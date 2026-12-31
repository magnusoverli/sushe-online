import { gothicIcon } from '../../../../../templates/gothic-icons.js';
import { escapeHtml } from '../../../utils/html-utils.js';
import { getCurrentUser } from '../../app-state.js';

export function sectionLabel(icon, label, detail) {
  return `<span class="g-settings-section-glyph">${gothicIcon(icon, { size: 23 })}</span>
    <span class="g-settings-section-text">
      <span class="g-settings-section-name">${escapeHtml(label)}</span>
      <span class="g-settings-section-summary">${escapeHtml(detail)}</span>
    </span>
    ${gothicIcon('right', { className: 'g-settings-section-chevron' })}`;
}

export function disclosureLabel(text, name = '') {
  return `<summary${name ? ` aria-label="${escapeHtml(name)}"` : ''}>${gothicIcon('right')}${escapeHtml(text)}</summary>`;
}

export function group(title, content) {
  return `<section class="settings-group">
    <h3 class="settings-group-title">${title}</h3>
    <div class="settings-group-content">${content}</div></section>`;
}

export function row(title, detail, controls = '', inputId = '') {
  const label = inputId ? `<label for="${inputId}">${title}</label>` : title;
  return `<div class="settings-row">
    <div class="settings-row-label">
      <div class="settings-label">${label}</div>
      ${detail ? `<div class="settings-description">${detail}</div>` : ''}
    </div>
    ${controls ? `<div class="settings-row-control">${controls}</div>` : ''}
  </div>`;
}

export function action(id, text, primary = false, name = '') {
  return `<button type="button" class="settings-button${primary ? ' g-btn-outline' : ''}" id="${id}" ${name ? `aria-label="${name}"` : ''}>${text}</button>`;
}

export function retry(message) {
  return `<div class="settings-error" role="alert">${message} <button class="settings-button" data-retry-settings>Retry</button></div>`;
}

export function timestamp(value, user = getCurrentUser(), zone = false) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(
    user?.dateFormat === 'DD/MM/YYYY' ? 'en-GB' : 'en-US',
    {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: user?.timeFormat === '12h',
      timeZoneName: zone ? 'short' : undefined,
    }
  );
}

export function switchButtons(label, options, active, attribute) {
  return `<div class="settings-switch" role="group" aria-label="${label}">${options
    .map(
      ([id, name]) =>
        `<button type="button" data-${attribute}="${id}" aria-pressed="${active === id}">${name}</button>`
    )
    .join('')}</div>`;
}

export function metric(label, value) {
  return row(
    label,
    '',
    `<span class="settings-datum">${value == null ? 'Unavailable' : escapeHtml(String(value))}</span>`
  );
}
