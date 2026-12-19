const { test, expect } = require('@playwright/test');
const { useTestAccount } = require('./test-account');

test.describe('Track picker', () => {
  const { id, signIn } = useTestAccount();

  async function openList(page, { mobile = false } = {}) {
    const api = await signIn(page);
    const response = await api.post('/api/lists', {
      data: {
        name: `Picks ${id}`,
        data: [
          {
            artist: `Artist ${id}`,
            album: 'Picker album',
            tracks: [
              { name: 'First', position: 1, length: 120000 },
              { name: 'Second', position: 2, length: 180000 },
              { name: 'Third', position: 3, length: 240000 },
            ],
          },
        ],
      },
    });
    expect(response.status()).toBe(201);
    const listId = (await response.json())._id;
    await page.reload();
    await page.locator(`#listNav [data-list-id="${listId}"]`).click();
    if (mobile) await page.setViewportSize({ width: 390, height: 844 });
    return { api, listId };
  }

  test('desktop: picks change only through I and II, swap is explicit', async ({
    page,
  }) => {
    await openList(page);
    const row = page.locator('.album-rows-container .album-row').first();
    const primary = row.locator('[data-field="primary-track-text"]');
    const secondary = row.locator('[data-field="secondary-track-text"]');
    await row.locator('.track-cell').click();
    const picker = page.locator('#trackPicker');
    await expect(picker).toBeVisible();

    // Clicking a row's name does nothing.
    await picker.locator('[data-tp-row="Second"] .tp-row-title').click();
    await expect(primary).toHaveText('Pick track');

    // A II on its own is allowed.
    await picker
      .locator('[data-tp-row="Second"] [data-tp-pick="secondary"]')
      .click();
    await expect(secondary).toContainText('Second');
    await expect(primary).toHaveCount(0);

    await picker
      .locator('[data-tp-row="Third"] [data-tp-pick="primary"]')
      .click();
    await expect(primary).toContainText('Third');
    await expect(secondary).toContainText('Second');

    // Swapping stays in the picker; hovering keeps both durations visible.
    await picker.locator('[data-tp-swap]').click();
    await expect(primary).toContainText('Second');
    await expect(secondary).toContainText('Third');
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await row.hover();
    await expect(
      row.getByRole('button', { name: 'Swap I and II' })
    ).toHaveCount(0);
    await expect(
      row.locator('[data-field="primary-track-duration"]')
    ).toBeVisible();
    await expect(
      row.locator('[data-field="secondary-track-duration"]')
    ).toBeVisible();

    // Keyboard: focus starts on I; move up one row and pick it for II.
    await row.locator('.track-cell').click();
    await expect(picker.locator('.tp-row.is-focused')).toHaveAttribute(
      'data-tp-row',
      'Second'
    );
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('2');
    await expect(secondary).toContainText('First');
    await expect(primary).toContainText('Second');
  });

  test('mobile: Pick track opens the sheet, the menu has Pick tracks', async ({
    page,
  }) => {
    const details = Promise.withResolvers();
    const external = [];
    await page.route('**/api/lists/*?profile=details', async (route) => {
      await details.promise;
      await route.continue();
    });
    await page.route('**/api/musicbrainz/tracks?*', async (route) => {
      external.push(route.request().url());
      await route.fulfill({ json: { tracks: [] } });
    });
    await openList(page, { mobile: true });
    const card = page.locator('.mobile-album-list .album-card').first();
    const labels = card.locator('[data-field$="track-mobile-text"]');
    await expect(labels.first()).toHaveText('Pick track');
    await labels.first().click();
    const sheet = page.locator('[data-sheet-panel] [data-track-picker]');
    await expect(sheet).toBeVisible();
    details.resolve();
    await sheet
      .locator('[data-tp-row="First"] [data-tp-pick="secondary"]')
      .click();
    await expect(labels).toHaveText(['', 'First']);
    expect(external).toEqual([]);
    await sheet.locator('[data-tp-close]').click();
    await expect(sheet).toHaveCount(0);

    await card.locator('[data-album-menu-btn]').click();
    await page.locator('[data-action="pick-tracks"]').click();
    await expect(sheet).toBeVisible();
    await sheet.locator('[data-tp-swap]').click();
    await expect(labels).toHaveText(['First', '']);
  });
});
