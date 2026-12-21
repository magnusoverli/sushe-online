const { test, expect } = require('@playwright/test');
const { useTestAccount } = require('./test-account');

const open = (page) => page.locator('#newSettingsButton').click();
const section = (page, id) =>
  page.locator(`.settings-nav-item[data-category="${id}"]`);
const mobileSection = (page, id) =>
  page.locator(`[data-settings-section="${id}"]`);

async function expectRowsFit(page) {
  const collisions = await page
    .locator('.settings-drawer-main')
    .evaluate((main) => {
      const failures = [];
      if (main.scrollWidth > main.clientWidth) failures.push('drawer');
      for (const row of main.querySelectorAll('.settings-row')) {
        if (!row.offsetWidth) continue;
        const [label, controls] = row.children;
        if (!controls) continue;
        const name = label.textContent.trim();
        const a = label.getBoundingClientRect();
        const b = controls.getBoundingClientRect();
        if (a.right > b.left && a.bottom > b.top && b.bottom > a.top)
          failures.push(name);
        if (row.scrollWidth > row.clientWidth) failures.push(name);
      }
      return failures;
    });
  expect(collisions).toEqual([]);
}

test.describe('Settings for members', () => {
  const { signIn } = useTestAccount();

  test('phone drill-down keeps drafts, focus and active section across resize', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await signIn(page);
    await open(page);
    await expect(mobileSection(page, 'admin')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Sign out' })).toHaveCount(1);
    await mobileSection(page, 'account').click();
    await expect(page.locator('#settingsDrawerTitle')).toBeFocused();
    await page.locator('#changeEmailBtn').click();
    const email = page.locator('#emailInput');
    await expect(email).toBeFocused();
    await email.fill('a-long-address-for-the-layout-test@example.com');
    await page.locator('#editUsernameBtn').click();
    const username = page.locator('#usernameInput');
    await expect(username).toBeFocused();
    await username.fill('bad name');
    await username.press('Enter');
    await expect(username).toHaveAttribute('aria-invalid', 'true');
    await username.press('Escape');
    await expect(page.locator('#editUsernameBtn')).toBeFocused();
    await expect(email).toHaveValue(
      'a-long-address-for-the-layout-test@example.com'
    );
    await email.press('Escape');
    await expectRowsFit(page);
    await page.locator('.g-settings-back').click();
    await expect(mobileSection(page, 'account')).toBeFocused();
    await mobileSection(page, 'visual').click();
    await page.locator('#timeFormatSelect').selectOption('12h');
    await expect(page.locator('#timeFormatExample')).toHaveText('9:45 PM');
    const custom = await page.locator('#accentColor').boundingBox();
    const first = await page
      .locator('[data-accent-swatch]')
      .first()
      .boundingBox();
    expect(custom.y + custom.height).toBeLessThanOrEqual(first.y);
    await expectRowsFit(page);
    await page.setViewportSize({ width: 1024, height: 720 });
    await expect(section(page, 'visual')).toHaveAttribute(
      'aria-current',
      'page'
    );
    await page.setViewportSize({ width: 390, height: 720 });
    await expect(page.locator('#settingsDrawerTitle')).toHaveText('Appearance');
    await page.locator('.g-settings-back').click();
    await expect(mobileSection(page, 'visual')).toContainText('12-hour clock');
  });

  test('retries a failed column save without losing the visible selection', async ({
    page,
  }) => {
    await signIn(page);
    await page.route('**/settings/update-column-visibility', (route) =>
      route.fulfill({ status: 503, json: { error: 'offline' } })
    );
    await open(page);
    await section(page, 'visual').click();
    const country = page.locator('[data-settings-column-id="country"]');
    await country.uncheck();
    await expect(page.locator('#columnsStatus')).toContainText(
      'Unsaved changes'
    );
    await page.unroute('**/settings/update-column-visibility');
    await page.locator('#columnsStatus button').click();
    await expect(page.locator('#columnsStatus')).toHaveText('Saved');
    await page.reload();
    await open(page);
    await section(page, 'visual').click();
    await expect(country).not.toBeChecked();
  });

  test('music service links target the correct view and retry a failed save', async ({
    page,
  }) => {
    await signIn(page);
    let reject = true;
    await page.route('**/settings/update-music-service', (route) =>
      reject
        ? route.fulfill({ status: 503, json: { error: 'offline' } })
        : route.continue()
    );
    await page.goto('about:blank');
    await page.goto('/#music-services');
    await expect(section(page, 'integrations')).toHaveAttribute(
      'aria-current',
      'page'
    );
    const select = page.locator('#musicServiceSelect');
    await select.selectOption('qobuz');
    await expect(select).toHaveValue('');
    reject = false;
    await page.locator('#musicServiceStatus button').click();
    await expect(select).toHaveValue('qobuz');
    await expect(page.locator('#playbackHint')).toContainText(
      'album links only'
    );
    await page.locator('[data-open-profile]').click();
    await expect(section(page, 'preferences')).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  test('Insights distinguishes error, empty, partial sync and unavailable counts', async ({
    page,
  }) => {
    await signIn(page);
    let offline = true;
    await page.route('**/api/preferences', (route) =>
      offline
        ? route.fulfill({ status: 503, json: { error: 'offline' } })
        : route.fulfill({ json: { success: true, data: null } })
    );
    await page.route('**/api/preferences/sync', (route) =>
      route.fulfill({
        json: { success: false, data: { errors: [{ source: 'spotify' }] } },
      })
    );
    await page.route('**/api/stats', (route) =>
      route.fulfill({ status: 503, json: { error: 'offline' } })
    );
    await open(page);
    await section(page, 'preferences').click();
    await expect(page.locator('.settings-drawer-main')).toContainText(
      'Could not load'
    );
    offline = false;
    await page.locator('[data-retry-settings]').click();
    await expect(page.locator('.settings-drawer-main')).toContainText(
      'No preference data yet'
    );
    await page.locator('#syncPreferencesBtn').click();
    await expect(page.locator('#profileSyncStatus')).toContainText(
      'Spotify could not sync'
    );
    await page.locator('[data-report=stats]').click();
    await expect(page.locator('#refreshStatsBtn')).toHaveText('Retry');
    await expect(page.locator('[data-report=stats]')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await page.unroute('**/api/stats');
    await page.locator('#refreshStatsBtn').click();
    await expect(page.locator('#refreshStatsBtn')).toHaveText('Refresh');
    await expectRowsFit(page);
  });

  test('granting admin access updates both menus immediately', async ({
    page,
  }) => {
    await signIn(page);
    await page.route('**/settings/request-admin', (route) =>
      route.fulfill({ json: { success: true } })
    );
    await open(page);
    await expect(section(page, 'admin')).toHaveCount(0);
    await page.locator('.settings-disclosure > summary').click();
    await page.locator('#adminCodeInput').fill('TEST');
    await page.locator('#requestAdminBtn').click();
    await expect(section(page, 'admin')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 740 });
    await page.locator('.g-settings-back').click();
    await expect(mobileSection(page, 'admin')).toBeVisible();
  });
});

test.describe('Settings for administrators', () => {
  const { signIn } = useTestAccount({ role: 'admin' });

  test('loads on demand, retries, and remembers expanded years and pending edits', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await signIn(page);
    let requests = 0;
    await page.route('**/api/admin/bootstrap', (route) => {
      requests++;
      return requests === 1
        ? route.fulfill({ status: 503, json: { error: 'offline' } })
        : route.fulfill({
            json: {
              hasData: true,
              aggregateLists: [{ year: 2026, status: {} }],
            },
          });
    });
    const model = 'Long model name for a small settings panel';
    await page.route('**/api/admin/album-summaries/models', (route) =>
      route.fulfill({
        json: {
          models: [
            { id: 'test', displayName: model, effortLevels: ['low', 'medium'] },
          ],
          config: { model: 'test', maxTokens: 4096 },
        },
      })
    );
    await open(page);
    await expect(page.locator('#editUsernameBtn')).toBeVisible();
    expect(requests).toBe(0);
    await section(page, 'admin').click();
    await page.locator('[data-retry-settings]').click();
    await expect(page.locator('.settings-task')).toHaveCount(6);
    await page.locator('#settings-years > summary').click();
    const year = page.locator('.aggregate-year-toggle');
    await year.evaluate((button) => {
      button.click();
      button.click();
      button.click();
    });
    await expect(year).toHaveAttribute('aria-expanded', 'true');
    await page.locator('#settings-jobs > summary').click();
    await page.locator('#settings-summary-model > summary').click();
    await expect(page.locator('#summaryModelSelect')).toHaveValue('test');
    await page.locator('#summaryMaxTokensInput').fill('8192');
    await expectRowsFit(page);
    await section(page, 'integrations').click();
    await expectRowsFit(page);
    await section(page, 'admin').click();
    await expect(page.locator('#summaryModelSelect')).toHaveValue('test');
    await expect(page.locator('#summaryMaxTokensInput')).toHaveValue('8192');
    await expect(page.locator('#aggregate-year-content-2026')).toBeVisible();
    await page.setViewportSize({ width: 320, height: 720 });
    await expectRowsFit(page);
    await page.locator('#settings-telegram > summary').click();
    await page.locator('#configureTelegramBtn').click();
    await expect(page.locator('#telegramStep2')).toHaveAttribute('inert', '');
    await expect(page.getByLabel('Bot token')).toHaveAttribute(
      'type',
      'password'
    );
  });
});
