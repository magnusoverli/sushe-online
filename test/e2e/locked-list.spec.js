const { test, expect } = require('@playwright/test');
const { useTestAccount } = require('./test-account');

test.describe('Locked main lists', () => {
  const { id, signIn } = useTestAccount();
  const year = 2025;

  async function openMainList(
    page,
    listYear = year,
    readLocks = () => ({ years: [year] })
  ) {
    const api = await signIn(page);
    async function create(name) {
      const response = await api.post('/api/lists', {
        data: {
          name,
          year: listYear,
          data: [{ artist: id, album: 'One', comments: 'Keep this visible' }],
        },
      });
      expect(response.status()).toBe(201);
      return (await response.json())._id;
    }
    const main = await create('Final');
    const other = await create('Listening');
    const response = await api.post(`/api/lists/${main}/main`, {
      data: { isMain: true },
    });
    expect(response.ok()).toBe(true);
    // Don't change lock settings for other test accounts.
    await page.route('**/api/locked-years', (route) =>
      route.fulfill({ json: readLocks() })
    );
    await page.reload();
    const list = (listId) =>
      page.locator(`#listNav [data-list-id="${listId}"]`);
    await list(main).click();
    await expect(page.locator('.album-row .comment-text')).toHaveText(
      'Keep this visible'
    );
    return { main, other: list(other) };
  }

  test('an open main list becomes read-only when its scheduled lock takes effect', async ({
    page,
  }) => {
    await page.clock.install();
    let due = false;
    const schedules = [{ year, lockAt: '2030-01-01T00:00:00Z' }];
    const { other } = await openMainList(page, year, () =>
      due ? { years: [year] } : { years: [], schedules, nextLockInMs: 60000 }
    );
    const add = page.locator('[data-g-add-album]');
    const countdown = page.locator('.g-list-head [data-lock-countdown]');
    await expect(countdown).toHaveText(/^Lockdown in: (01:00|00:5\d)$/);
    await expect(add).toBeEnabled();
    await page.clock.fastForward(10000);
    await expect(countdown).toHaveText(/^Lockdown in: 00:(50|4\d)$/);
    due = true;
    await page.clock.fastForward(51000);
    await expect(add).toBeDisabled();
    await expect(countdown).toBeHidden();
    await expect(page.locator('#listNav .sidebar-group-lock')).toBeVisible();
    await other.click();
    await expect(add).toBeEnabled();
  });

  test('the countdown follows the main list across views and ticks without reloading', async ({
    page,
  }, testInfo) => {
    await page.clock.install();
    const { main, other } = await openMainList(page, year, () => ({
      years: [],
      schedules: [{ year, lockAt: '2030-01-01T00:00:00Z' }],
      nextLockInMs: ((3 * 24 + 7) * 60 + 9) * 60000,
    }));
    const timer = page.getByRole('timer');
    await expect(timer).toHaveText('Lockdown in: 03 days, 07:09');
    await expect(page.locator('.g-list-head-title')).toHaveText('Final');
    await page.screenshot({ path: testInfo.outputPath('desktop.png') });
    await other.click();
    await expect(timer).toHaveCount(0);
    await page.locator(`#listNav [data-list-id="${main}"]`).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.mobile-album-list')).toBeVisible();
    await expect(timer).toHaveText('Lockdown in: 03 days, 07:09');
    await page.clock.fastForward(61000);
    await expect(timer).toHaveText('Lockdown in: 03 days, 07:08');
    await page.screenshot({ path: testInfo.outputPath('mobile.png') });
  });

  test('dims edits while keeping the sidebar lock, downloads and copying available', async ({
    page,
  }) => {
    const { main, other } = await openMainList(page);
    await expect(page.locator('#listNav .sidebar-group-lock')).toBeVisible();
    await expect(page.getByText(`Year ${year} is locked`)).toHaveCount(0);
    const add = page.locator('[data-g-add-album]');
    await expect(add).toBeDisabled();
    await expect(add).toHaveCSS('opacity', '0.45');
    await expect(page.locator('.g-list-head-columns')).toBeEnabled();
    const row = page.locator('.album-row');
    await expect(row.locator('.comment-cell')).toBeDisabled();
    await expect(row.locator('.country-cell')).toHaveAttribute(
      'tabindex',
      '-1'
    );
    // Bypass Playwright's aria-disabled check to exercise the click guard.
    await row.locator('.comment-text').click({ force: true });
    await expect(row.locator('textarea')).toHaveCount(0);
    await expect(page.locator('#albumFieldEditor')).toHaveCount(0);
    await expect(row.locator('.track-cell .text-empty-field')).toBeHidden();
    await expect(row.locator('.track-cell')).toBeDisabled();
    await row.locator('.track-cell').click({ force: true });
    await expect(page.locator('#trackPicker')).toHaveCount(0);

    const openAlbumMenu = () =>
      row.locator('.album-name').click({ button: 'right' });
    await openAlbumMenu();
    for (const action of ['edit', 'move', 'remove']) {
      await expect(page.locator(`#${action}AlbumOption`)).toBeDisabled();
    }
    await expect(page.locator('#playAlbumOption')).toBeEnabled();
    await expect(page.locator('#copyAlbumOption')).toBeEnabled();
    await page.locator('[data-g-list-menu]').click();
    for (const action of ['renameList', 'toggleMain', 'deleteList']) {
      await expect(page.locator(`#${action}Option`)).toBeDisabled();
    }
    await expect(page.locator('#downloadListOption')).toBeEnabled();

    await other.click({ button: 'right' });
    await expect(page.locator('#renameListOption')).toBeEnabled();
    await expect(page.locator('#deleteListOption')).toBeEnabled();
    await expect(page.locator('#toggleMainOption')).toBeDisabled();
    await page.locator('.g-list-head-title').click();
    await other.click();
    await expect(add).toBeEnabled();
    await expect(row.locator('.comment-cell')).toBeEnabled();
    await expect(row.locator('.country-cell')).toHaveAttribute('tabindex', '0');
    await openAlbumMenu();
    await expect(page.locator('#editAlbumOption')).toBeEnabled();
    for (const mode of ['Move', 'Copy']) {
      await page.locator('#' + mode.toLowerCase() + 'AlbumOption').hover();
      await page.locator(`#album${mode}Submenu [data-year="${year}"]`).hover();
      const destination = page.locator(
        `#album${mode}ListsSubmenu [data-target-list="${main}"]`
      );
      await expect(destination).toBeDisabled();
      await expect(destination).toContainText('Final (2025, main)');
    }
  });

  test('disables the mobile add button and write actions in both sheets', async ({
    page,
  }) => {
    const { main } = await openMainList(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.year-locked-banner')).toHaveCount(0);
    const fab = page.locator('#addAlbumFAB');
    await expect(fab).toBeVisible();
    await expect(fab).toBeDisabled();
    // The Gothic seal stays solid over the cards; its edge and plus dim instead.
    await expect(fab).toHaveCSS('opacity', '1');
    await expect(fab).toHaveClass(/year-lock-disabled/);
    await page.locator('[data-album-menu-btn]').click();
    const action = (name) =>
      page.locator(`[data-sheet-panel] [data-action="${name}"]`);
    for (const name of ['edit', 'move', 'remove']) {
      await expect(action(name)).toBeDisabled();
    }
    await expect(action('copy')).toBeEnabled();
    await action('cancel').click();
    await expect(fab).toBeDisabled();
    await page.getByRole('button', { name: 'Open menu' }).click();
    await expect(fab).toHaveCSS('opacity', '0');
    await page.locator(`#mobileListNav [data-list-menu-btn="${main}"]`).click();
    for (const name of ['edit', 'toggle-main', 'delete']) {
      await expect(action(name)).toBeDisabled();
    }
    await expect(action('download-toggle')).toBeEnabled();
  });

  test('only allows importing under a new name on conflict', async ({
    page,
  }) => {
    await openMainList(page);
    await page.locator('#fileInput').setInputFiles({
      name: 'Final.json',
      mimeType: 'application/json',
      buffer: Buffer.from('[]'),
    });
    await expect(page.locator('#importConflictModal')).toBeVisible();
    await expect(page.locator('#importMergeBtn')).toBeDisabled();
    await expect(page.locator('#importOverwriteBtn')).toBeDisabled();
    await expect(page.locator('#importRenameBtn')).toBeEnabled();
  });

  test('prevents moving an unlocked main list into a locked year', async ({
    page,
  }) => {
    await openMainList(page, year + 1);
    await expect(page.locator('[data-g-add-album]')).toBeEnabled();
    await page.locator('[data-g-list-menu]').click();
    await page.locator('#renameListOption').click();
    const input = page.locator('#editListYear');
    const save = page.locator('#confirmRenameBtn');
    await input.fill(String(year));
    await expect(save).toBeDisabled();
    await expect(page.locator('#editYearError')).toContainText('locked year');
    await input.fill(String(year + 1));
    await expect(save).toBeEnabled();
  });

  test('recommendations can only be added to editable destinations', async ({
    page,
  }) => {
    await page.route('**/api/app-bootstrap*', async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      await route.fulfill({
        response,
        json: { ...json, recommendationYears: [year] },
      });
    });
    await page.route(`**/api/recommendations/${year}`, (route) =>
      route.fulfill({
        json: {
          recommendations: [
            { artist: 'Artist', album: 'Two', recommended_by: 'Listener' },
          ],
          locked: false,
        },
      })
    );
    const { main, other } = await openMainList(page);
    await page
      .locator(`#listNav [data-recommendations-year="${year}"]`)
      .click();
    await page
      .locator('.recommendations-grid .album-name')
      .click({ button: 'right' });
    await page.locator('#addToListOption').hover();
    await page.locator(`[data-add-year="${year}"]`).hover();
    await expect(
      page.locator(`[data-add-target-list="${main}"]`)
    ).toBeDisabled();
    const listening = page
      .locator('[data-add-target-list]')
      .filter({ hasText: 'Listening' });
    await expect(listening).toBeEnabled();
    const listeningCount = other.locator('.sidebar-count');
    await expect(listeningCount).toHaveText('1');
    await listening.click();
    // This tab gets no realtime echo of its own add; the sidebar updates locally.
    await expect(listeningCount).toHaveText('2');
    await page.locator('.recommendations-header').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('[data-rec-menu-btn]').click();
    await page.locator('[data-action="add-to-list"]').click();
    const sheet = page.locator('[data-sheet-panel]');
    await expect(sheet.locator(`[data-target-list="${main}"]`)).toBeDisabled();
    await expect(sheet.getByText('Listening')).toBeEnabled();
  });
});
