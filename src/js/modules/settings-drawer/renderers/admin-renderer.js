import { gothicIcon } from '../../../../../templates/gothic-icons.js';
import { escapeHtml } from '../../../utils/html-utils.js';
import { retry } from './settings-elements.js';
import { renderPeople } from './admin-people.js';
import { renderJobs, renderReview } from './admin-catalog.js';
import { renderYears } from './admin-years.js';

function task(key, title, detail, content) {
  return `<details class="settings-task" id="settings-${key}">
    <summary><span><span class="settings-label">${title}</span><span class="settings-description">${escapeHtml(detail)}</span></span>${gothicIcon('right')}</summary>
    <div class="settings-task-body">${content}</div>
  </details>`;
}

export function createSettingsAdminRenderer() {
  function renderAdminCategory(data) {
    if (!data.hasData) return retry('Could not load admin settings.');
    const {
      aggregateLists: years = [],
      users = [],
      telegram = {},
      telegramRecs = {},
    } = data;
    const pending = data.events?.pending || [];
    const connected = telegram.configured
      ? telegram.chatTitle || 'Connected'
      : 'Not configured';
    return (
      task(
        'years',
        'Yearly lists',
        `${years.length} years · Locks, contributors and reveal`,
        renderYears(years)
      ) +
      task(
        'people',
        'People and access',
        `${users.length} members · ${pending.length} pending`,
        renderPeople(users, pending)
      ) +
      task(
        'jobs',
        'Catalog jobs',
        'Summaries, images and availability',
        renderJobs(data)
      ) +
      task(
        'review',
        'Review and import',
        'Cleanup, duplicates and historical lists',
        renderReview(data)
      ) +
      task(
        'telegram',
        'Telegram',
        connected,
        renderTelegram(telegram, telegramRecs)
      ) +
      task(
        'backup',
        'Backup and restore',
        'Database download and recovery',
        renderBackup()
      )
    );
  }
  return { renderAdminCategory };
}

function renderTelegram(telegram, telegramRecs) {
  return `<!-- Telegram Notifications -->
<div class="settings-group">
  <h3 class="settings-group-title">Telegram notifications</h3>
  <div class="settings-group-content">
    <div class="settings-row">
      <div class="settings-row-label">
        <label class="settings-label">Status</label>
        <p class="settings-description">
          ${
            telegram.configured
              ? `Connected to ${escapeHtml(telegram.chatTitle || 'Telegram group')}${telegram.topicName ? ` (${escapeHtml(telegram.topicName)})` : ''}`
              : 'Not configured'
          }
        </p>
      </div>
      <div class="settings-row-control">
        ${
          telegram.configured
            ? `<button id="disconnectTelegramBtn" class="settings-button settings-button-danger">Disconnect</button>`
            : `<button id="configureTelegramBtn" class="settings-button">Configure</button>`
        }
      </div>
    </div>
    ${
      telegram.configured
        ? `
    <div class="settings-row">
      <div class="settings-row-label">
        <label class="settings-label">Recommendation Notifications</label>
        <p class="settings-description">
          ${
            telegramRecs.recommendationsEnabled
              ? 'New recommendations are posted to Telegram'
              : 'Enable to post new recommendations to Telegram'
          }
        </p>
      </div>
      <div class="settings-row-control flex gap-2">
        <button id="toggleTelegramRecsBtn" class="settings-button ${telegramRecs.recommendationsEnabled ? 'settings-button-danger' : ''}">
          ${telegramRecs.recommendationsEnabled ? 'Disable' : 'Enable'}
        </button>
        ${
          telegramRecs.recommendationsEnabled
            ? `<button id="testTelegramRecsBtn" class="settings-button">Test</button>`
            : ''
        }
      </div>
    </div>
    `
        : ''
    }
  </div>
</div>`;
}

function renderBackup() {
  return `<!-- Database Management -->
<div class="settings-group">
  <h3 class="settings-group-title">Database management</h3>
  <div class="settings-group-content">
    <div class="settings-row">
      <div class="settings-row-label">
        <label class="settings-label">Backup Database</label>
        <p class="settings-description">Download a backup of the entire database</p>
      </div>
      <a id="downloadBackupBtn" href="/admin/backup" class="settings-button" download>Download Backup</a>
    </div>
    <div class="settings-row">
      <div class="settings-row-label">
        <label class="settings-label">Restore Database</label>
        <p class="settings-description">Use a trusted .dump file up to 256 MiB. Restoring replaces the live database and signs everyone out.</p>
      </div>
      <button id="restoreDatabaseBtn" class="settings-button settings-button-danger">Restore Backup</button>
    </div>
  </div>
</div>`;
}
