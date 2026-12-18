const { test, expect } = require('@playwright/test');
const { downloadPDF } = require('./pdf-download');
const { useTestAccount, reloadWithSidebar } = require('./test-account');

async function openPicker(page, listId, mobile) {
  if (mobile) {
    const button = page.locator(
      `#mobileListNav [data-list-menu-btn="${listId}"]`
    );
    if (!(await button.isVisible()))
      await page.getByRole('button', { name: 'Open menu' }).click();
    await button.click();
    await page.locator('[data-action="download-toggle"]').click();
    await page.locator('[data-action="download-pdf"]').click();
  } else {
    await page
      .locator(`#listNav [data-list-id="${listId}"]`)
      .click({ button: 'right' });
    await page.locator('#downloadListOption').hover();
    await page.locator('[data-download-action="pdf"]').click();
  }
  const dialog = page.getByRole('dialog', { name: 'Download as PDF' });
  await expect(dialog.getByRole('button', { name: /^Dark/ })).toBeFocused();
  await expect(dialog.getByRole('button', { name: /^Light/ })).toBeVisible();
  return dialog;
}

test.describe('PDF downloads', () => {
  const { signIn, id } = useTestAccount();
  for (const mobile of [false, true]) {
    test(`${mobile ? 'mobile' : 'desktop'} loads PDF assets on demand and downloads an eleven-album list`, async ({
      page,
    }) => {
      const fonts = new Set();
      const exportRequests = [];
      page.on('request', (req) => {
        if (req.url().endsWith('.ttf')) fonts.add(req.url());
        if (req.url().includes('?export=true')) exportRequests.push(req.url());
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
      await reloadWithSidebar(page);
      const picker = await openPicker(page, listId, mobile);
      await page.keyboard.press('Escape');
      await expect(picker).toBeHidden();
      expect(exportRequests).toHaveLength(0);
      expect(fonts.size).toBe(0);
      for (const theme of ['Dark', 'Light']) {
        await openPicker(page, listId, mobile);
        const pdf = await downloadPDF(page, theme, 'Graphite.pdf');
        expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(2);
        for (const family of ['CormorantGaramond', 'Inter', 'JetBrainsMono']) {
          expect(pdf.includes(`/BaseFont /${family}`)).toBe(true);
        }
      }
      expect(exportRequests).toHaveLength(2);
      expect(fonts.size).toBe(3);
    });
  }
});
