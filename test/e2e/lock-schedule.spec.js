const { test, expect } = require('@playwright/test');
const { useTestAccount } = require('./test-account');

test.describe('Scheduled main list locks', () => {
  test.use({ timezoneId: 'Europe/Oslo' });
  const { signIn } = useTestAccount({ role: 'admin' });

  for (const width of [1440, 390]) {
    test(`sets, edits and cancels a deadline at ${width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 844 });
      await signIn(page);
      const writes = [];
      // Keep year-wide changes isolated from parallel tests.
      await page.route('**/api/locked-years', (route) => {
        const lockAt = writes.at(-1)?.lockAt;
        const schedules = lockAt ? [{ year: 2026, lockAt }] : [];
        return route.fulfill({ json: { years: [], schedules } });
      });
      await page.route('**/api/admin/bootstrap', (route) =>
        route.fulfill({
          json: {
            hasData: true,
            aggregateLists: [{ year: 2026, status: { locked: false } }],
          },
        })
      );
      await page.route('**/api/aggregate-list/2026/lock-schedule', (route) => {
        writes.push(route.request().postDataJSON());
        return route.fulfill({ json: { success: true } });
      });
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page
        .locator(
          '[data-category="admin"]:visible, [data-settings-section="admin"]:visible'
        )
        .click();
      await page.locator('#settings-years > summary').click();
      await page.locator('.aggregate-year-toggle').click();
      const schedule = page.locator('.aggregate-schedule-lock');
      await schedule.click();
      const dialog = page.locator('#yearLockSchedule');
      const input = dialog.getByLabel(/Date and time \(Europe\/Oslo\)/);
      const save = dialog.locator('[data-save-schedule]');
      await input.fill('2000-01-01T12:00');
      await save.click();
      await expect(dialog.getByRole('alert')).toContainText('future');
      expect(writes).toEqual([]);
      await input.fill('2099-01-02T00:30');
      await expect(dialog.getByRole('alert')).toBeHidden();
      await page.screenshot({ path: testInfo.outputPath('schedule.png') });
      await save.click();
      await expect(dialog).toHaveCount(0);
      await expect(schedule).toContainText('2099');
      await page.screenshot({ path: testInfo.outputPath('scheduled.png') });
      await schedule.click();
      await expect(input).toHaveValue('2099-01-02T00:30');
      await input.fill('2099-06-10T18:00');
      await save.click();
      await expect(dialog).toHaveCount(0);
      await schedule.click();
      await dialog.getByText('Cancel schedule').click();
      await expect(schedule).toHaveText('Schedule lock');
      expect(writes).toEqual([
        { lockAt: '2099-01-01T23:30:00.000Z' },
        { lockAt: '2099-06-10T16:00:00.000Z' },
        { lockAt: null },
      ]);
    });
  }
});
