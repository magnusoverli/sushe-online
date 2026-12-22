const { test, expect } = require('@playwright/test');
const { useTestAccount, reloadWithSidebar } = require('./test-account');

const account = useTestAccount();
async function openMenu(page, side = 'right') {
  const api = await account.signIn(page);
  const source = await api.post('/api/lists', {
    data: { name: 'Source', data: [{ artist: 'Artist', album: 'Record' }] },
  });
  const id = (await source.json())._id;
  for (const year of [2024, 2025]) {
    await api.post('/api/lists', {
      data: { name: 'Target ' + year, year, data: [] },
    });
  }
  await api.post('/api/lists/setup-dismiss');
  await reloadWithSidebar(page);
  await page.locator(`#listNav [data-list-id="${id}"]`).click();
  const row = page.locator('.album-row').first();
  await expect(row).toBeVisible();
  const x = side === 'left' ? (await row.boundingBox()).width - 20 : 100;
  await row.click({ button: 'right', position: { x, y: 16 } });
  await expect(page.locator('#albumContextMenu')).toBeVisible();
}

test('only the current album action is highlighted on the first frame', async ({
  page,
}) => {
  await openMenu(page);
  const menu = page.locator('#albumContextMenu');
  await expect(menu.locator('button').first()).toHaveCSS(
    'transition-duration',
    '0s'
  );
  await menu.evaluate((root) => {
    window.highlights = [];
    const buttons = [...root.querySelectorAll('button')];
    for (const button of buttons) {
      button.addEventListener('mouseenter', () => {
        requestAnimationFrame(() => {
          const lit = buttons.filter(
            (el) =>
              window.getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)'
          );
          window.highlights.push(lit.map((el) => el.id));
        });
      });
    }
  });
  const actions = [
    'editAlbumOption',
    'myAudioOption',
    'moveAlbumOption',
    'copyAlbumOption',
    'removeAlbumOption',
  ];
  for (const id of actions) {
    const rect = await page.locator('#' + id).boundingBox();
    await page.mouse.move(rect.x + 42, rect.y + rect.height / 2);
  }
  await expect
    .poll(() => page.evaluate(() => window.highlights.length))
    .toBe(actions.length);
  expect(await page.evaluate(() => window.highlights)).toEqual(
    actions.map((id) => [id])
  );
});

for (const side of ['left', 'right']) {
  test(`crossing Copy diagonally keeps the ${side}-opening Move submenu usable`, async ({
    page,
  }) => {
    await openMenu(page, side);
    const move = page.locator('#moveAlbumOption');
    const panel = page.locator('#albumMoveSubmenu');
    await move.hover();
    const year = panel.locator('[data-year="2024"]');
    await expect(year).toBeVisible();
    await expect(panel).toHaveAttribute('data-submenu-side', side);
    const target = await year.boundingBox();
    const copy = await page.locator('#copyAlbumOption').boundingBox();
    const left = side === 'left';
    await page.mouse.move(copy.x + (left ? 6 : copy.width - 6), copy.y + 3);
    await page.mouse.move(
      target.x + (left ? target.width - 5 : 5),
      target.y + target.height / 2
    );
    const list = page.locator('#albumMoveListsSubmenu [data-target-list]');
    await expect(list).toBeVisible();
    await list.hover();
    await expect(list).toHaveText(/Target 2024/);
    for (const item of [year, list])
      await expect(item).toHaveCSS('transition-duration', '0s');
    await page.locator('#myAudioOption').hover();
    await expect(panel).toBeHidden();
    await expect(list).toBeHidden();
  });
}
