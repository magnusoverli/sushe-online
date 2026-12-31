import { escapeHtml } from '../../../utils/html-utils.js';

export function accessList(users, { year, contributors = false }) {
  const kind = contributors ? 'contributor' : 'recommender';
  const suffix = contributors ? '' : 'Recs';
  const rows = users.map((user) => {
    const checked = contributors ? user.is_contributor : user.has_access;
    const detail = contributors ? user.list_name : user.email;
    const albums = contributors
      ? `<span class="settings-datum">${Number(user.album_count || 0)} albums</span>`
      : '';
    return `<label class="settings-member">
      <input type="checkbox" class="${kind}-checkbox"
        data-user-id="${escapeHtml(user.user_id)}" ${checked ? 'checked' : ''}>
      <span>${escapeHtml(user.username || 'Unknown')}
        <span class="settings-description">${escapeHtml(detail || '')}</span>
      </span>
      ${albums}
    </label>`;
  });
  return `<div class="settings-row-control">
    <button id="selectAll${suffix}Btn-${year}" class="settings-button">Select all</button>
    <button id="deselectAll${suffix}Btn-${year}" class="settings-button">Clear all</button>
  </div>
  <div class="settings-members">${rows.join('')}</div>`;
}
