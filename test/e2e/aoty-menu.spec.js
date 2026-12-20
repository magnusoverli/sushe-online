const { test, expect } = require('@playwright/test');
const { readFile } = require('node:fs/promises');
const { downloadPDF } = require('./pdf-download');
const { useTestAccount } = require('./test-account');

test.describe('Album of the Year list menu', () => {
  const { signIn } = useTestAccount();
  test.beforeEach(async ({ page }) => {
    const albums = Array.from({ length: 11 }, (_, i) => ({
      albumId: String(i),
      artist: 'Opeth',
      album: `Record ${i}`,
      rank: i === 1 ? 1 : i + 1,
      totalPoints: i < 2 ? 20 : 20 - i,
      voters: [{ username: 'Listener' + (i % 8), position: i + 1, points: 10 }],
      coverImage: i === 0 ? '/api/albums/0/cover?size=thumb' : '',
    }));
    await page.route('**/api/revealed-years', (route) =>
      route.fulfill({
        json: {
          years: [2025, 2024].map((year) => ({
            year,
            totalAlbums: albums.length,
          })),
        },
      })
    );
    await page.route('**/api/aggregate-list/2025', (route) =>
      route.fulfill({
        json: {
          year: 2025,
          revealed: true,
          data: { albums, participantCount: 2 },
        },
      })
    );
    await page.route('**/api/albums/0/cover?*', (route) =>
      route.fulfill({ path: 'public/favicon.png' })
    );
  });

  async function download(page, button, format) {
    const ready = page.waitForEvent('download');
    await button.click();
    const file = await ready;
    expect(file.suggestedFilename()).toBe(`Album of the Year 2025.${format}`);
    return readFile(await file.path(), 'utf8');
  }

  async function preparePersonalList(page) {
    const api = await signIn(page);
    const created = await api.post('/api/lists', {
      data: { name: 'Personal', year: 2025 },
    });
    expect(created.status()).toBe(201);
    const listId = (await created.json())._id;
    expect(
      (
        await api.post(`/api/lists/${listId}/main`, { data: { isMain: true } })
      ).ok()
    ).toBe(true);
    await page.reload();
    return listId;
  }

  test('mobile contributor controls clear the header ornament', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 884, height: 800 });
    await preparePersonalList(page);
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page
      .locator('#mobileListNav [data-aoty-year="2025"]')
      .first()
      .click();
    const filter = page.locator('.aoty-view .agg-filter');
    await expect(filter).toBeVisible();
    for (const width of [884, 390]) {
      await page.setViewportSize({ width, height: 800 });
      const gap = await filter.evaluate(
        (el) =>
          Math.min(
            ...Array.from(
              el.querySelectorAll('.agg-filter-label,.agg-chip'),
              (item) => item.getBoundingClientRect().top
            )
          ) -
          document
            .querySelector('#mobileCurrentListName')
            .closest('header')
            .getBoundingClientRect().bottom
      );
      expect(gap).toBeGreaterThanOrEqual(12);
      const clearance = await page
        .locator('.g-header')
        .evaluate(
          (header) =>
            header.getBoundingClientRect().bottom -
            Math.max(
              ...Array.from(
                header.querySelectorAll(
                  '.g-header-actions button,#mobileAlbumSearchBtn'
                ),
                (button) => button.getBoundingClientRect().bottom
              )
            )
        );
      expect(clearance).toBeGreaterThanOrEqual(12);
    }
  });

  test('right-click targets the chosen year, then restores all owned list actions', async ({
    page,
    context,
  }) => {
    const listId = await preparePersonalList(page);
    const personal = page.locator(`#listNav [data-list-id="${listId}"]`);
    const year = page.locator('#listNav [data-aoty-year="2025"]');
    const menu = page.locator('#contextMenu');
    const copy = menu.getByRole('button', { name: 'Copy Link' });
    await personal.click({ button: 'right' });
    await expect(page.locator('#renameListOption')).toBeVisible();
    // The open personal list menu covers the right half of the row below.
    await year.click({ button: 'right', position: { x: 12, y: 12 } });
    await expect(menu.locator('button:visible')).toHaveText([
      'Download List...',
      'Copy Link',
    ]);
    await expect(year).not.toHaveAttribute('aria-current', 'page');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await copy.click();
    await expect(menu).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(new URL('/aggregate-list/2025', page.url()).href);
    await year.click({ button: 'right' });
    await page.locator('#downloadListOption').hover();
    const json = await download(
      page,
      page.locator('[data-download-action="json"]'),
      'json'
    );
    expect(JSON.parse(json).albums).toHaveLength(11);
    await expect(menu).toBeHidden();
    await personal.click({ button: 'right' });
    await expect(page.locator('#deleteListOption')).toBeVisible();
    await expect(copy).toBeHidden();
    await page.locator('#downloadListOption').hover();
    const ready = page.waitForEvent('download');
    await page.locator('[data-download-action="csv"]').click();
    expect((await ready).suggestedFilename()).toBe('Personal.csv');
  });

  test('the list header offers the same read-only actions when the section is collapsed', async ({
    page,
  }) => {
    await signIn(page);
    await page.locator('#listNav [data-aoty-year="2025"]').click();
    await page.locator('#listNav [data-aoty-root-toggle]').click();
    await page.locator('[data-g-list-menu]').click();
    await expect(page.locator('#contextMenu button:visible')).toHaveText([
      'Download List...',
      'Copy Link',
    ]);
    await page.locator('#downloadListOption').click();
    const csv = await download(
      page,
      page.locator('[data-download-action="csv"]'),
      'csv'
    );
    expect(
      csv
        .split('\r\n')
        .slice(1, 4)
        .map((row) => row.split(',')[0])
    ).toEqual(['1', '1', '3']);
  });

  test('desktop offers a print PDF for an unselected year', async ({
    page,
  }) => {
    await preparePersonalList(page);
    await page
      .locator('#listNav [data-aoty-year="2025"]')
      .click({ button: 'right' });
    await page.locator('#downloadListOption').hover();
    await page.locator('[data-download-action="pdf"]').click();
    const pdf = await downloadPDF(page, 'Light', 'Album of the Year 2025.pdf');
    expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(2);
    expect(pdf).toContain('/Subtype /Image');
  });

  test('mobile uses the standard list sheet and downloads a ranked Graphite PDF with artwork', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const id = await preparePersonalList(page);
    await page.getByRole('button', { name: 'Open menu' }).click();
    const year = page.locator('#mobileListNav [data-aoty-menu="2025"]');
    const personal = page.locator(
      `#mobileListNav [data-list-menu-btn="${id}"]`
    );
    await year.hover();
    const geometry = (button) =>
      button.evaluate((el) => {
        const { x, width, height } = el.getBoundingClientRect();
        return { x, width, height };
      });
    expect(await geometry(year)).toEqual(await geometry(personal));
    await year.click();
    const sheet = page.locator('[data-sheet-panel]');
    await expect(sheet.locator('h3')).toHaveText('Album of the Year 2025');
    await expect(sheet.locator('button:visible')).toHaveText([
      'Download List...',
      'Copy Link',
      'Cancel',
    ]);
    await sheet.locator('[data-action="download-toggle"]').click();
    await expect(sheet.locator('[data-download-options] button')).toHaveText([
      'Download as JSON',
      'Download as PDF',
      'Download as CSV',
    ]);
    await sheet.locator('[data-action="download-pdf"]').click();
    const pdf = await downloadPDF(page, 'Dark', 'Album of the Year 2025.pdf');
    expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(2);
    expect(pdf).toContain('/BaseFont /CormorantGaramond');
    expect(pdf).toContain('/Subtype /Image');
    await expect(sheet).toBeHidden();
  });
});
