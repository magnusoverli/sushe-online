const { test, expect } = require('@playwright/test');
const { useTestAccount } = require('./test-account');

const { signIn } = useTestAccount({ role: 'admin' });

async function expectHexagon(action) {
  await expect(action).toBeVisible();
  const frame = await action.evaluate((el) => ({
    outer: globalThis.getComputedStyle(el, '::before').clipPath,
    inner: globalThis.getComputedStyle(el, '::after').clipPath,
    height: el.offsetHeight,
    border: globalThis.getComputedStyle(el).borderTopWidth,
  }));
  expect(frame.outer).toMatch(/^polygon\(/);
  expect(frame.inner).toEqual(frame.outer);
  expect(frame.border).toBe('0px');
  expect(frame.height).toBeGreaterThanOrEqual(
    action.page().viewportSize().width < 1024 ? 44 : 40
  );
}

async function openAdmin(page, width) {
  await page.setViewportSize({ width, height: 760 });
  await signIn(page);
  await page.route('**/api/admin/bootstrap', (route) =>
    route.fulfill({
      json: { hasData: true, aggregateLists: [{ year: 2026, status: {} }] },
    })
  );
  await page.locator('#newSettingsButton').click();
  const section = (id) =>
    page.locator(
      width < 1024
        ? `[data-settings-section="${id}"]`
        : `.settings-nav-item[data-category="${id}"]`
    );
  if (width < 1024) await section('account').click();
  await expectHexagon(page.locator('#changeEmailBtn'));
  if (width < 1024) await page.locator('.g-settings-back').click();
  await section('admin').click();
  await expect(
    page.locator('.settings-task > summary .g-settings-section-glyph')
  ).toHaveCount(6);
}

function backup(name) {
  return {
    name,
    mimeType: 'application/octet-stream',
    buffer: Buffer.alloc(1536),
  };
}

async function expectFits(dialog) {
  const overflowing = await dialog
    .locator(
      '.dialog, .dialog-body, .dialog-actions, .dialog-actions button, .settings-file-picker, .settings-file-info'
    )
    .evaluateAll((parts) =>
      parts
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className)
    );
  expect(overflowing).toEqual([]);
}

for (const width of [320, 1440]) {
  test(`backup selection is accessible and validates file drops at ${width}px`, async ({
    page,
  }) => {
    await openAdmin(page, width);
    await page.locator('#settings-backup > summary').click();
    await expectHexagon(page.locator('#downloadBackupBtn'));
    const restore = page.locator('#restoreDatabaseBtn');
    await expectHexagon(restore);
    await restore.click();

    const dialog = page.locator('#restoreDatabaseModal');
    const input = dialog.getByLabel('PostgreSQL backup');
    const confirm = dialog.locator('#confirmRestoreBtn');
    await expectHexagon(
      dialog.locator('.settings-file-picker .settings-button')
    );
    await expectHexagon(confirm);
    await expect(confirm).toBeDisabled();

    const chooser = page.waitForEvent('filechooser');
    await input.press('Enter');
    await (await chooser).setFiles(backup('invalid.zip'));
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog.getByRole('alert')).toContainText('.dump');
    await expect(confirm).toBeDisabled();

    const file = backup(`<b>${'backup'.repeat(18)}.dump`);
    await input.drop({ files: file });
    await expect(dialog.locator('#backupFileInputSelection')).toHaveText(
      `${file.name} · 1.5 KiB`
    );
    await expect(
      dialog.getByText('Change file', { exact: true })
    ).toBeVisible();
    await expect(dialog.getByRole('alert')).toBeHidden();
    await expect(confirm).toBeEnabled();
    await expectFits(dialog);

    await input.drop({ files: [file, backup('another.dump')] });
    await expect(dialog.getByRole('alert')).toContainText('one backup');
    await expect(confirm).toBeDisabled();
    expect(await input.evaluate((el) => el.files.length)).toBe(0);
    await input.setInputFiles([]);
    await expect(dialog.getByText('Choose backup')).toBeVisible();
    await expect(confirm).toBeDisabled();
    await dialog.locator('#cancelRestoreBtn').click();
    await expect(dialog).toBeHidden();
  });
}

test('nested year actions and audit dialog keep their frames without a stale progress toast', async ({
  page,
}) => {
  await openAdmin(page, 320);
  await page.route('**/api/admin/aggregate-audit/2026', (route) =>
    route.fulfill({
      json: { summary: { totalChangesNeeded: 1 }, duplicates: [{}] },
    })
  );
  await page.route('**/api/admin/aggregate-audit/2026/diagnose', (route) =>
    route.fulfill({ json: {} })
  );
  await page.locator('#settings-years > summary').click();
  await page.locator('.aggregate-year-toggle').click();
  await expectHexagon(page.locator('.aggregate-manage-contributors'));
  const audit = page.locator('.aggregate-audit');
  await expectHexagon(audit);
  await audit.click();
  const dialog = page.locator('#audit-modal-2026');
  await expectHexagon(dialog.locator('#previewFixBtn-2026'));
  await expectHexagon(dialog.locator('#applyFixBtn-2026'));
  await expectFits(dialog);
  await expect(
    page.locator('#toast.show').filter({ hasText: 'Running audit' })
  ).toBeHidden();
  await expect(audit).toHaveText('Audit data');
});

test('historical list picker accepts multiple files and keeps actions in view', async ({
  page,
}) => {
  await openAdmin(page, 320);
  await page.locator('#settings-review > summary').click();
  await page.locator('#historicalListImportBtn').click();
  const dialog = page.locator('#historicalListImportModal');
  const files = [2024, 2025].map((year) => ({
    name: `${year}.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        list: { name: 'Best records', year },
        albums: [],
      })
    ),
  }));
  await dialog.getByLabel('List JSON files').drop({ files });
  await expect(dialog.locator('#historicalImportFilesSelection')).toContainText(
    '2 files'
  );
  await expect(dialog.locator('[data-import-row]')).toHaveCount(2);
  await expectHexagon(dialog.locator('#previewHistoricalImportBtn'));
  await expect(dialog.locator('#previewHistoricalImportBtn')).toBeDisabled();
  await expectFits(dialog);
});
