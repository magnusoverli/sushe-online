const { test, expect } = require('@playwright/test');
const { useTestAccount } = require('./test-account');

test('registration passwords can be revealed independently and pages allow zoom', async ({
  page,
}) => {
  await page.goto('/register');
  await expect(page.locator('meta[name=viewport]')).not.toHaveAttribute(
    'content',
    /maximum-scale|user-scalable/
  );
  for (const field of ['password', 'confirmPassword']) {
    const toggle = page.locator('button[aria-controls="' + field + '"]');
    await toggle.press('Enter');
    await expect(page.locator('#' + field)).toHaveAttribute('type', 'text');
    await expect(page.locator('input[type=password]')).toHaveCount(1);
    await toggle.press('Space');
    await expect(page.locator('#' + field)).toHaveAttribute('type', 'password');
  }
});

test.describe('List interactions', () => {
  const { signIn } = useTestAccount();
  test.beforeEach(async ({ page }) => {
    const api = await signIn(page);
    const response = await api.post('/api/lists', {
      data: {
        name: 'Grid check',
        data: [
          {
            artist: 'Artist',
            album: 'Record',
            tracks: [{ name: 'Track', position: 1, length: 123000 }],
          },
        ],
      },
    });
    expect(response.status()).toBe(201);
    const list = await response.json();
    await page.reload();
    await page.locator('#listNav [data-list-id="' + list._id + '"]').click();
    await expect(page.locator('.album-row')).toBeVisible();
  });

  test('empty album fields share the dim Gothic placeholder color', async ({
    page,
  }) => {
    const fields = page.locator('.album-row .text-empty-field:visible');
    const expected = await page.evaluate(() => {
      const sample = document.createElement('span');
      sample.style.color =
        'color-mix(in srgb, var(--palette-smoke) 80%, var(--palette-obsidian))';
      document.body.append(sample);
      const color = window.getComputedStyle(sample).color;
      sample.remove();
      return color;
    });
    await expect(fields).toContainText(['Genre 2', 'Pick track', 'Comment']);
    const colors = await fields.evaluateAll((nodes) =>
      nodes.map((node) => window.getComputedStyle(node).color)
    );
    expect([...new Set(colors)]).toEqual([expected]);
  });

  test('Pick track shares the vertical centre of the other album fields', async ({
    page,
  }) => {
    const row = page.locator('.album-row');
    const track = row.getByText('Pick track', { exact: true });
    await expect(track).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const fields = row.locator(
      '.country-cell > span, .genre-1-cell > span, .genre-2-cell > span, .track-cell .text-empty-field, .comment-text'
    );
    await expect(fields).toHaveCount(5);
    await expect
      .poll(() =>
        fields.evaluateAll((elements) => {
          const centres = elements.map((element) => {
            const { y, height } = element.getBoundingClientRect();
            return y + height / 2;
          });
          if (centres.length !== 5 || centres.includes(0)) return Infinity;
          return Math.max(...centres) - Math.min(...centres);
        })
      )
      .toBeLessThanOrEqual(1);
  });

  test('narrow desktop headings fit and align with rows after horizontal scrolling', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.evaluate(() => document.fonts.ready);
    await page.locator('#albumContainer').evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    await expect
      .poll(() =>
        page.evaluate(() => {
          const cells = document.querySelectorAll('.album-row > div');
          return Array.from(document.querySelectorAll('.album-header > div'))
            .filter(
              (label, index) =>
                label.scrollWidth > label.clientWidth + 1 ||
                Math.abs(
                  label.getBoundingClientRect().left -
                    cells[index].getBoundingClientRect().left
                ) > 1
            )
            .map((label) => label.className);
        })
      )
      .toEqual([]);
    await expect(page.locator('.album-header .comment-2-cell')).toBeInViewport({
      ratio: 1,
    });
  });

  test('album actions and submenu triggers share typography and row spacing', async ({
    page,
  }) => {
    await page.locator('.album-row').click({ button: 'right' });
    const menu = page.locator('#albumContextMenu');
    await expect(menu.locator('#myAudioOption')).toBeVisible();
    await expect(
      menu.locator('#playAlbumOption .fa-chevron-right')
    ).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const styles = await menu.locator('button:visible').evaluateAll((buttons) =>
      buttons.map((button) => {
        const style = window.getComputedStyle(button);
        return {
          fontSize: style.fontSize,
          fontWeight: style.fontWeight,
          color: style.color,
          padding: style.padding,
          height: style.height,
        };
      })
    );
    for (const style of styles) expect(style).toEqual(styles[0]);
  });

  test('list and album menus fit a short viewport and dismiss on Escape', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 360 });
    await page.getByRole('button', { name: 'List options' }).click();
    await expect(page.locator('#contextMenu')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(page.locator('#contextMenu')).toBeHidden();
    await page.locator('.album-row').click({ button: 'right' });
    await expect(page.locator('#albumContextMenu')).toBeInViewport({
      ratio: 1,
    });
    await page.keyboard.press('Escape');
    await expect(page.locator('#albumContextMenu')).toBeHidden();
  });

  test('track picker supports the keyboard and restores focus', async ({
    page,
  }) => {
    const track = page.locator('.album-row .track-cell');
    await expect(track).toHaveAttribute('tabindex', '0');
    for (const key of ['Space', 'Enter']) {
      await track.press(key);
      await expect(page.locator('#trackPicker')).toBeVisible();
      await expect(track).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(track).toBeFocused();
      await expect(track).toHaveAttribute('aria-expanded', 'false');
    }
  });

  test('manual drafts survive cancelled dismissal and require explicit discard', async ({
    page,
  }) => {
    await page.locator('[data-g-add-album]').click();
    await page.locator('#manualEntryBtn').click();
    await page.locator('#manualArtist').fill('Draft');
    await page.keyboard.press('Escape');
    await expect(page.locator('#confirmationCancelBtn')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#manualArtist')).toHaveValue('Draft');
    await page.locator('#cancelManualEntry').click();
    await page.locator('#confirmationConfirmBtn').click();
    await page.locator('#manualEntryBtn').click();
    await expect(page.locator('#manualArtist')).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(page.locator('#addAlbumModal')).toBeHidden();
  });

  test('phone drawer and album sheets return focus to visible triggers', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.locator('#sidebar')).toBeHidden();
    const menu = page.getByRole('button', { name: 'Open menu' });
    await menu.click();
    const close = page.getByRole('button', { name: 'Close menu' });
    await expect(close).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('#mobileMenuDrawer :focus')).toHaveCount(1);
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
    const actions = page.getByRole('button', { name: 'Album actions' });
    await actions.click();
    await page.getByRole('button', { name: 'Edit details' }).click();
    await expect(page.locator('#albumEditModal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(actions).toBeFocused();

    await menu.click();
    await expect(close).toBeFocused();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator('#mobileMenu')).toHaveAttribute(
      'data-open',
      'false'
    );
    await page.locator('#aboutButton').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#newSettingsButton')).toBeFocused();
  });
});
