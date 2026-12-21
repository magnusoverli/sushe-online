const { test, expect } = require('@playwright/test');
const { useTestAccount } = require('./test-account');

const { signIn } = useTestAccount({ role: 'admin' });
const album = {
  album: 'The Sleeping City (Deluxe Edition)',
  artist: 'An Abstract Illusion',
};

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await signIn(page);
  await page.route('**/api/admin/bootstrap', (route) =>
    route.fulfill({ json: { hasData: true } })
  );
  await page.locator('#newSettingsButton').click();
  await page.locator('[data-settings-section="admin"]').click();
  await page.locator('#settings-review > summary').click();
});

async function expectDialogFits(dialog) {
  await expect(dialog).toBeVisible();
  const overflow = await dialog
    .locator(
      '.dialog-foot, .dialog-actions, .dialog-body, .duplicate-variant-choice span, .review-comparison'
    )
    .evaluateAll((elements) =>
      elements
        .filter((element) => element.scrollWidth > element.clientWidth)
        .map((element) => element.className)
    );
  expect(overflow).toEqual([]);
}

test('keyboard selection keeps exclusions and never submits a merge', async ({
  page,
}) => {
  const members = ['a', 'b', 'c'].map((id) => ({ ...album, album_id: id }));
  await page.route('**/admin/api/scan-duplicates?*', (route) =>
    route.fulfill({ json: { clusters: [{ members }] } })
  );
  const merges = [];
  await page.route('**/admin/api/merge-cluster', (route) => {
    merges.push(route.request().postDataJSON());
    return route.fulfill({ json: {} });
  });
  const previews = [];
  await page.route('**/admin/api/merge-cluster/dry-run', (route) => {
    previews.push(route.request().postDataJSON());
    return route.fulfill({ json: {} });
  });

  await page.locator('#scanDuplicatesBtn').click();
  const dialog = page.locator('#duplicateReviewModal');
  await expectDialogFits(dialog);
  const excluded = dialog.locator('input[data-album-id="c"]');
  await excluded.press('Space');
  await expect(excluded).not.toBeChecked();
  const choice = dialog.locator('[data-variant-id="b"]');
  await choice.press('Enter');
  await expect(choice).toBeFocused();
  await expect(choice).toHaveAttribute('aria-pressed', 'true');
  await expect(excluded).not.toBeChecked();
  await dialog.locator('#previewClusterBtn').press('Enter');
  await expect(dialog.locator('#clusterPreviewPanel')).toBeVisible();
  expect(previews).toEqual([{ canonicalAlbumId: 'b', retireAlbumIds: ['a'] }]);
  expect(merges).toEqual([]);
  await excluded.check();
  await expect(dialog.locator('#clusterPreviewPanel')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#scanDuplicatesBtn')).toBeVisible();
});

test('manual comparison restores actions after reviewing an integrity warning', async ({
  page,
}) => {
  const manualId = 'manual-album-with-an-unusually-long-id-<b>01</b>';
  await page.route('**/api/admin/audit/manual-albums?*', (route) =>
    route.fulfill({
      json: {
        totalManual: 12,
        totalWithMatches: 1,
        integrityIssues: [
          {
            severity: 'low',
            manualId,
            description: 'Check entry',
            fixAction: 'manual_review',
          },
        ],
        manualAlbums: [
          {
            ...album,
            manualId,
            usedIn: [],
            matches: [{ ...album, albumId: 'a', confidence: 98 }],
          },
        ],
      },
    })
  );
  await page.locator('#auditManualAlbumsBtn').click();
  const dialog = page.locator('#manualAlbumAuditModal');
  await expect(dialog.getByText(manualId, { exact: false })).toBeVisible();
  await dialog.locator('#auditProceedBtn').click();
  await expect(dialog.locator('.review-comparison').last()).toBeInViewport();
  await expect(dialog.locator('.review-comparison').first()).toContainText(
    manualId
  );
  await expectDialogFits(dialog);
  await expect(dialog.locator('#auditMergeBtn')).toBeVisible();
  await expect(dialog.locator('#auditDistinctBtn')).toBeVisible();
  await dialog.locator('#auditSkipBtn').click();
  await expect(dialog.locator('#auditEmpty')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('#auditManualAlbumsBtn').click();
  await dialog.locator('#auditProceedBtn').click();
  await expect(dialog.locator('#auditEmpty')).toBeHidden();
  await expect(dialog.locator('#auditSkipBtn')).toBeVisible();
});
