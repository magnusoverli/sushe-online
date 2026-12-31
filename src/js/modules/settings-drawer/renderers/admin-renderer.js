import { escapeHtml } from '../../../utils/html-utils.js';
import {
  action,
  group,
  retry,
  row,
  sectionLabel,
} from './settings-elements.js';
import { renderPeople } from './admin-people.js';
import { renderJobs, renderReview } from './admin-catalog.js';
import { renderYears } from './admin-years.js';

function task(key, icon, title, detail, content) {
  return `<details class="settings-task" id="settings-${key}">
    <summary>${sectionLabel(icon, title, detail)}</summary>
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
      group(
        'Community',
        task(
          'years',
          'years',
          'Yearly lists',
          `${years.length} ${years.length === 1 ? 'year' : 'years'} · Locks, contributors and reveal`,
          renderYears(years)
        ) +
          task(
            'people',
            'people',
            'People and access',
            `${users.length} ${users.length === 1 ? 'member' : 'members'} · ${pending.length} pending`,
            renderPeople(users, pending)
          )
      ) +
      group(
        'Catalog',
        task(
          'jobs',
          'disc',
          'Catalog jobs',
          'Summaries, images and availability',
          renderJobs(data)
        ) +
          task(
            'review',
            'import',
            'Review and import',
            'Cleanup, duplicates and historical lists',
            renderReview(data)
          )
      ) +
      group(
        'System',
        task(
          'telegram',
          'send',
          'Telegram',
          connected,
          renderTelegram(telegram, telegramRecs)
        ) +
          task(
            'backup',
            'database',
            'Backup and restore',
            'Database and private audio',
            renderBackup()
          )
      )
    );
  }
  return { renderAdminCategory };
}

function renderTelegram(telegram, { recommendationsEnabled }) {
  const title = 'Telegram notifications';
  if (!telegram.configured)
    return group(
      title,
      row(
        'Status',
        'Not configured',
        action('configureTelegramBtn', 'Configure')
      )
    );

  const name = [telegram.chatTitle || 'Telegram group', telegram.topicName]
    .filter(Boolean)
    .join(' · ');
  const status = row(
    'Status',
    'Connected to ' + escapeHtml(name),
    '<button id="disconnectTelegramBtn" class="settings-button settings-button-danger">Disconnect</button>'
  );
  const notifications = row(
    'Recommendation notifications',
    recommendationsEnabled
      ? 'New recommendations are posted to Telegram'
      : 'Enable to post new recommendations to Telegram',
    recommendationsEnabled
      ? '<button id="toggleTelegramRecsBtn" class="settings-button settings-button-danger">Disable</button>' +
          action('testTelegramRecsBtn', 'Test')
      : action('toggleTelegramRecsBtn', 'Enable')
  );
  return group(title, status + notifications);
}

function renderBackup() {
  const database = group(
    'Database management',
    row(
      'Download a backup',
      'Includes lists, accounts, recording details and the audio recovery key. Audio files are separate.',
      '<a id="downloadBackupBtn" href="/admin/backup" class="settings-button" download>Download backup</a>'
    ) +
      row(
        'Restore the database',
        'Restoring replaces the live database and signs everyone out. Audio files stay in place.',
        '<button id="restoreDatabaseBtn" class="settings-button settings-button-danger">Restore backup</button>'
      )
  );
  const audio = group(
    'Private audio',
    row(
      'Back up recordings',
      'Download encrypted recordings. Store the database dump separately. Anyone with both files can recover the audio.',
      action('downloadAudioBackupBtn', 'Download audio')
    ) +
      row(
        'Restore recordings',
        'Restore missing files at any time after the database. Existing files and ownership stay intact.',
        action('restoreAudioBackupBtn', 'Restore audio')
      ) +
      row(
        'Audio integrity',
        'Compare saved recordings with files on disk. No files are deleted.',
        action('checkAudioIntegrityBtn', 'Check again')
      ) +
      '<div id="audioIntegrity" role="status" class="settings-description"></div>'
  );
  return database + audio;
}
