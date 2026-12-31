import { escapeHtml } from '../../../utils/html-utils.js';
import { getCurrentUser } from '../../app-state.js';
import { disclosureLabel, group, row, timestamp } from './settings-elements.js';

function member(user) {
  const current = user._id === getCurrentUser()?._id;
  const id = escapeHtml(String(user._id));
  const name = escapeHtml(user.username || user.email);
  const role = user.role === 'admin';
  const who = `${name}${role ? ' · Admin' : ''}${current ? ' (You)' : ''}`;
  const detail = `${Number(user.listCount || 0)} lists · ${escapeHtml(user.email || 'No email')}`;
  const controls = `<button class="settings-button admin-view-lists" data-user-id="${id}" aria-label="View lists for ${name}">View lists</button>
    <details class="settings-disclosure">
      ${disclosureLabel('Manage', `Manage ${user.username || user.email}`)}
      <div class="settings-row-control">
      ${
        role
          ? `<button class="settings-button settings-button-danger admin-revoke-admin" data-user-id="${id}">Revoke admin</button>`
          : `<button class="settings-button admin-grant-admin" data-user-id="${id}">Grant admin</button>`
      }
      <button class="settings-button settings-button-danger admin-delete-user" data-user-id="${id}">Delete</button>
      </div>
    </details>`;
  return `<div data-member="${name} ${escapeHtml(user.email)}">${row(who, detail, current ? '' : controls)}</div>`;
}

function pendingEvent(event) {
  const id = escapeHtml(String(event.id));
  const actions = (event.actions || [])
    .map(
      (action) =>
        `<button class="settings-button admin-event-action ${action.id === 'reject' ? 'settings-button-danger' : ''}"
      data-event-id="${id}" data-action="${escapeHtml(action.id)}">${escapeHtml(action.label)}</button>`
    )
    .join('');
  const priority = escapeHtml(event.priority || 'normal');
  const detail = [
    event.description,
    event.data?.username,
    timestamp(event.created_at),
  ]
    .filter(Boolean)
    .map(escapeHtml)
    .join(' · ');
  return `<div data-event-id="${id}" data-event-data="${escapeHtml(JSON.stringify(event))}">
    ${row(escapeHtml(event.title || 'Pending event'), `Priority ${priority} · ${detail}`, actions)}</div>`;
}

export function renderPeople(users, pending) {
  return (
    group(
      'Pending events',
      pending.length
        ? pending.map(pendingEvent).join('')
        : '<p class="settings-description">No pending events</p>'
    ) +
    group(
      'User management',
      `<label class="settings-label" for="settingsMemberSearch">Find a member</label>
      <input type="search" id="settingsMemberSearch" class="settings-input w-full" placeholder="Name or email">
      ${users.map(member).join('')}<p class="settings-description" id="noMatchingMembers" role="status" ${users.length ? 'hidden' : ''}>No matching members</p>`
    )
  );
}
