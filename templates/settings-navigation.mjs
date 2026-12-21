import { gothicIcon } from './gothic-icons.js';

export const settingsSections = [
  { id: 'account', label: 'Account', group: 'Personal', icon: 'account' },
  { id: 'integrations', label: 'Music services', icon: 'services' },
  { id: 'visual', label: 'Appearance', icon: 'sliders' },
  { id: 'preferences', label: 'Insights', group: 'Library', icon: 'listening' },
  { id: 'admin', label: 'Admin', group: 'Management', icon: 'admin' },
];

export const sectionId = (category) =>
  category === 'stats' ? 'preferences' : category;

export const signOut = `<a class="settings-sign-out" href="/logout">${gothicIcon('out')}Sign out</a>`;

export function renderSettingsNavigation(role) {
  return (
    settingsSections
      .filter(({ id }) => id !== 'admin' || role === 'admin')
      .map(({ id, label, group }) => {
        const current = id === 'account';
        return `
        ${group ? `<div class="settings-nav-caption">${group}</div>` : ''}
        <button type="button" data-category="${id}" class="settings-nav-item${current ? ' active' : ''}" ${current ? 'aria-current="page"' : ''}>${label}</button>`;
      })
      .join('') + signOut
  );
}
