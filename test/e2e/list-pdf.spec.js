const { test, expect } = require('@playwright/test');
const { readFile } = require('node:fs/promises');
const { useTestAccount } = require('./test-account');

test.describe('PDF downloads', () => {
  const { signIn, id } = useTestAccount();
  for (const mobile of [false, true]) {
    test(`${mobile ? 'mobile' : 'desktop'} loads PDF assets on demand and downloads an eleven-album list`, async ({
      page,
    }) => {
      const fonts = new Set();
      page.on('request', (req) => {
        if (req.url().endsWith('.ttf')) fonts.add(req.url());
      });
      const api = await signIn(page);
      const name = 'Graphite';
      const created = await api.post('/api/lists', {
        data: {
          name,
          year: 2024,
          data: Array.from({ length: 11 }, (_, i) => ({
            artist: id,
            album: i === 0 ? '日本語' : `Record ${i}`,
          })),
        },
      });
      expect(created.status()).toBe(201);
      const listId = (await created.json())._id;
      // Keep the setup wizard out of the way when exporting a secondary list.
      let mainId = listId;
      if (mobile) {
        const other = await api.post('/api/lists', {
          data: { name: 'Ranked', year: 2024 },
        });
        mainId = (await other.json())._id;
        await page.setViewportSize({ width: 390, height: 844 });
      }
      const main = await api.post(`/api/lists/${mainId}/main`, {
        data: { isMain: true },
      });
      expect(main.ok()).toBe(true);
      await page.reload();
      if (mobile) {
        await page.getByRole('button', { name: 'Open menu' }).click();
        await page
          .locator(`#mobileListNav [data-list-menu-btn="${listId}"]`)
          .click();
        await page.locator('[data-action="download-toggle"]').click();
      } else {
        await page
          .locator(`#listNav [data-list-id="${listId}"]`)
          .click({ button: 'right' });
        await page.locator('#downloadListOption').hover();
      }
      expect(fonts.size).toBe(0);
      const download = page.waitForEvent('download', { timeout: 15000 });
      await page
        .locator(
          mobile
            ? '[data-action="download-pdf"]'
            : '[data-download-action="pdf"]'
        )
        .click();
      const file = await download;
      expect(file.suggestedFilename()).toBe('Graphite.pdf');
      const pdf = await readFile(await file.path(), 'latin1');
      expect(pdf.startsWith('%PDF-')).toBe(true);
      expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(2);
      for (const family of ['CormorantGaramond', 'Inter', 'JetBrainsMono']) {
        expect(pdf.includes(`/BaseFont /${family}`)).toBe(true);
      }
      expect(fonts.size).toBe(3);
    });
  }
});
