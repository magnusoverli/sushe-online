import { gothicIcon } from '../../../../../templates/gothic-icons.js';
import { escapeHtml } from '../../../utils/html-utils.js';
import { DEFAULT_ACCENT } from '../../../utils/color-utils.js';
import { accentName, renderAccentSwatches } from '../accent-swatches.js';
import {
  action,
  disclosureLabel,
  group,
  metric,
  row,
  timestamp,
} from './settings-elements.js';

function editRow(name, value, draft) {
  const email = name === 'Email';
  const id = email ? 'emailInput' : 'usernameInput';
  if (!draft[`editing${name}`]) {
    const edit = action(
      email ? 'changeEmailBtn' : 'editUsernameBtn',
      'Edit',
      false,
      `Edit ${name.toLowerCase()}`
    );
    return row(name, escapeHtml(value), edit);
  }
  return `<div class="settings-editor">
    <label for="${id}" class="settings-label">${name}</label>
    <input type="${email ? 'email' : 'text'}" id="${id}" value="${escapeHtml(draft[`temp${name}`] ?? value)}"
      autocomplete="${name.toLowerCase()}" class="settings-input" ${email ? '' : 'maxlength="30"'} aria-describedby="${id}Error">
    <div class="settings-error" role="alert" id="${id}Error"></div>
    <div class="settings-row-control">
      <button type="button" id="cancel${name}Btn" class="settings-quiet">Cancel</button>
      ${action(`save${name}Btn`, 'Save', true, `Save ${name.toLowerCase()}`)}
    </div>
  </div>`;
}

function adminRequest() {
  return `<details class="settings-disclosure">
    ${disclosureLabel('Use an admin code')}
    ${row(
      'Admin code',
      '',
      `<input type="text" id="adminCodeInput" class="settings-input" autocapitalize="characters" maxlength="8" aria-describedby="adminCodeInputError">
      ${action('requestAdminBtn', 'Submit', true)}`,
      'adminCodeInput'
    )}
    <div class="settings-error" role="alert" id="adminCodeInputError"></div>
  </details>`;
}

function connection(service, connected) {
  const status = `<span class="settings-connection${connected ? ' connected' : ''}">${connected ? 'Connected' : 'Not connected'}</span>`;
  if (!connected)
    return row(
      service,
      status,
      action(`connect${service}Btn`, `Connect ${service}`, true)
    );
  const reauthorize =
    service === 'Spotify' ? action('reauthorizeSpotifyBtn', 'Reauthorize') : '';
  return row(
    service,
    status,
    `${reauthorize}
    <details class="settings-options">
      <summary class="g-btn g-btn-quiet g-btn-hex" aria-label="${service} options" title="${service} options">${gothicIcon('more')}</summary>
      <div><button type="button" class="settings-button settings-button-danger" id="disconnect${service}Btn">Disconnect ${service}</button></div>
    </details>`
  );
}

function select(id, value, options) {
  return `<select class="settings-select" id="${id}">${options
    .map(
      ([key, label, disabled]) =>
        `<option value="${key}" ${key === value ? 'selected' : ''} ${disabled ? 'disabled' : ''}>${label}</option>`
    )
    .join('')}</select>`;
}

export function serviceDetails({ musicService, spotifyAuth, tidalAuth }) {
  const available = [spotifyAuth && 'Spotify', tidalAuth && 'Tidal'].filter(
    Boolean
  );
  const selected = available.find(
    (name) => name.toLowerCase() === musicService
  );
  const fallback = available[0];
  return {
    playback:
      musicService === 'qobuz'
        ? 'Qobuz opens album links only.'
        : available.length
          ? `Automatic playback uses ${fallback}.`
          : 'Connect Spotify or Tidal to enable playback.',
    playlists:
      selected ||
      (available.length === 2
        ? 'Ask each time'
        : available[0] || 'Connect a service'),
  };
}

function renderIntegrationsCategory(data) {
  const { playback, playlists } = serviceDetails(data);
  const options = [
    ['', 'Automatic'],
    ['spotify', 'Spotify', !data.spotifyAuth],
    ['tidal', 'Tidal', !data.tidalAuth],
    ['qobuz', 'Qobuz'],
  ];
  return (
    group(
      'Connections',
      connection('Spotify', data.spotifyAuth) +
        connection('Tidal', data.tidalAuth)
    ) +
    group(
      'Defaults',
      row(
        'Open albums in',
        `<span id="playbackHint">${playback}</span>`,
        select('musicServiceSelect', data.musicService, options),
        'musicServiceSelect'
      ) +
        saveStatus('musicService') +
        row(
          'Playlist export',
          'Available on Spotify and Tidal',
          `<span class="settings-datum" id="playlistService">${playlists}</span>`
        )
    ) +
    group(
      'My Audio',
      row(
        'Private recordings',
        'Manage your uploads and storage',
        action('myAudioSettings', 'Manage', false, 'Manage My Audio')
      )
    ) +
    group(
      'Listening data',
      row(
        data.spotifyAuth ? 'Spotify and your lists' : 'Your lists',
        '',
        `<button class="settings-button" data-open-profile>View profile ${gothicIcon('right')}</button>`
      )
    )
  );
}

function saveStatus(id) {
  return `<div class="settings-save" role="status" id="${id}Status"></div>`;
}

function renderAccent(color) {
  return `<div class="settings-accent"><div class="settings-label" id="accentName">${accentName(color)}</div>
    <div class="settings-description settings-datum" id="accentHex">${escapeHtml(color.toUpperCase())}</div>
    <div class="settings-accent-control">${renderAccentSwatches(color)}
      <label class="settings-custom" title="Custom accent">${gothicIcon('pen')}
        <input type="color" id="accentColor" value="${escapeHtml(color)}" aria-label="Custom accent">
      </label>
    </div></div>${saveStatus('accentColor')}`;
}

export function formatExample(field, format) {
  if (field === 'timeFormat') return format === '12h' ? '9:45 PM' : '21:45';
  return format === 'DD/MM/YYYY' ? '21/12/2026' : '12/21/2026';
}

function formatRow(label, field, value, options) {
  const id = field + 'Select';
  const sample = `<span class="settings-datum" id="${field}Example">${formatExample(field, value)}</span>`;
  return row(label, sample, select(id, value, options), id) + saveStatus(field);
}

function renderStatsCategory({ listCount, totalAlbums, systemStats: stats }) {
  const incomplete = listCount == null || totalAlbums == null || !stats;
  const community = stats
    ? metric('Members', stats.totalUsers) +
      metric(
        'Members who updated a list in the past 7 days',
        stats.activeUsers
      ) +
      metric('Administrators', stats.adminUsers) +
      metric('Lists', stats.totalLists) +
      metric('Unique albums', stats.totalAlbums)
    : '';
  return (
    group(
      'Your library',
      metric('Lists', listCount) + metric('Albums', totalAlbums)
    ) +
    group('Community', community) +
    row(
      incomplete
        ? '<span role="alert" class="settings-error">Some statistics are unavailable.</span>'
        : 'Statistics',
      '',
      action('refreshStatsBtn', incomplete ? 'Retry' : 'Refresh')
    )
  );
}

export function createSettingsCoreRenderers({
  categoryData = {},
  getToggleableColumns,
  isColumnVisible,
} = {}) {
  function renderAccountCategory(data) {
    const draft = categoryData.account || {};
    const memberSince = timestamp(data.createdAt);
    return (
      group(
        'Profile',
        editRow('Email', data.email, draft) +
          editRow('Username', data.username, draft) +
          (memberSince ? row('Member since', memberSince) : '')
      ) +
      group(
        'Security',
        row('Password', '', action('changePasswordBtn', 'Change password'))
      ) +
      group(
        'Access',
        row('Role', '', data.role === 'admin' ? 'Administrator' : 'Member') +
          (data.role === 'admin' ? '' : adminRequest())
      )
    );
  }

  function renderVisualCategory(data) {
    const columns = getToggleableColumns()
      .map(
        ({ id, label }) =>
          `<label><input type="checkbox" data-settings-column-id="${escapeHtml(id)}" ${isColumnVisible(id) ? 'checked' : ''}>${escapeHtml(label)}</label>`
      )
      .join('');
    return (
      group('Accent color', renderAccent(data.accentColor || DEFAULT_ACCENT)) +
      group(
        'Date and time',
        formatRow('Time format', 'timeFormat', data.timeFormat, [
          ['24h', '24-hour'],
          ['12h', '12-hour'],
        ]) +
          formatRow('Date format', 'dateFormat', data.dateFormat, [
            ['MM/DD/YYYY', 'MM/DD/YYYY'],
            ['DD/MM/YYYY', 'DD/MM/YYYY'],
          ])
      ) +
      group(
        'Desktop columns',
        `<div id="columnVisibilityToggles">${columns}</div>
        <p class="settings-description">Applies to all desktop album lists.</p>${saveStatus('columns')}`
      ) +
      '<p class="settings-description">Changes save automatically.</p>'
    );
  }

  return {
    renderAccountCategory,
    renderIntegrationsCategory,
    renderVisualCategory,
    renderStatsCategory,
  };
}
