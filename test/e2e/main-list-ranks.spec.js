const { test, expect } = require('@playwright/test');
const { useTestAccount } = require('./test-account');

test.describe('Personal main list ranks', () => {
  const { id, signIn } = useTestAccount();
  const year = 2026;

  async function createList(api, name, data, listYear = year) {
    const response = await api.post('/api/lists', {
      data: { name, year: listYear, data },
    });
    expect(response.status()).toBe(201);
    return (await response.json())._id;
  }

  async function markMain(api, listId, isMain = true) {
    const response = await api.post(`/api/lists/${listId}/main`, {
      data: { isMain },
    });
    expect(response.ok()).toBe(true);
  }

  async function setup(page, { classic = false } = {}) {
    const api = await signIn(page);
    if (classic) {
      const result = await api.post('/settings/update-ui-variant', {
        data: { uiVariant: 'classic' },
      });
      expect(result.ok()).toBe(true);
    }

    const create = createList.bind(null, api);
    const record = (album) => ({
      album,
      artist: `Artist ${id}`,
      release_date: '2024-02-01',
    });
    const main = await create('Ranked', ['One', 'Two', 'Three'].map(record));
    const items = await (await page.request.get(`/api/lists/${main}`)).json();
    const copy = (index) => ({
      ...record(items[index].album),
      album_id: items[index].album_id,
      comments: 'My notes',
    });
    const other = await create('Other', [copy(2), record('Unranked'), copy(0)]);
    const replacement = await create('Replacement', [copy(0), copy(2)]);
    const previous = await create('Previous', [copy(2)], year - 1);
    const undated = await create('Undated', [copy(2)], null);
    const setMain = markMain.bind(null, api);
    await setMain(main);
    expect((await api.post('/api/lists/setup-dismiss')).ok()).toBe(true);
    await page.evaluate(
      (listId) => localStorage.setItem('lastSelectedList', listId),
      other
    );
    await page.reload();
    const nav = page.locator('#listNav');
    const select = async (listId) => {
      if (listId === undated) {
        const collections = nav.getByRole('button', {
          name: 'Collections',
          exact: true,
        });
        if ((await collections.getAttribute('aria-expanded')) === 'false')
          await collections.click();
      }
      const leaf = page.locator(`[data-list-id="${listId}"]`);
      const toggle = nav
        .locator('.group-section')
        .filter({ has: leaf })
        .locator('.group-header-btn');
      if ((await toggle.getAttribute('aria-expanded')) === 'false')
        await toggle.click();
      await nav.locator(leaf).click();
    };
    const rows = page.locator('.album-rows-container .album-row');
    const ranks = rows.locator('.position-cell');
    return {
      api,
      main,
      other,
      replacement,
      previous,
      undated,
      select,
      setMain,
      rows,
      ranks,
    };
  }

  async function reverse(page, api, listId) {
    const current = await page.request.get(`/api/lists/${listId}`);
    const order = (await current.json())
      .map((album) => album.album_id)
      .reverse();
    const result = await api.post(`/api/lists/${listId}/reorder`, {
      data: { order },
      headers: { 'If-Match': `"${current.headers()['x-list-revision']}"` },
    });
    expect(result.ok()).toBe(true);
  }

  test('shows ranks on first open and reconciles main changes without replacing the editor', async ({
    page,
  }) => {
    const { api, main, replacement, setMain, rows, ranks } = await setup(page);
    await expect(rows.locator('.album-name')).toHaveText([
      'Three',
      'Unranked',
      'One',
    ]);
    await expect(ranks).toHaveText(['3', '', '1']);
    await expect(ranks.first()).toHaveAttribute('title', 'Main list #3');
    await rows.first().locator('.comment-cell').click();
    const text = page.locator('#albumFieldEditor textarea');
    await expect(text).toHaveValue('My notes');
    await text.fill('Stay with this row');
    await reverse(page, api, main);
    await expect(ranks).toHaveText(['1', '', '3']);
    await expect(text).toHaveValue('Stay with this row');
    await text.press('Enter');
    await expect(rows.first().locator('.comment-cell')).toHaveText(
      'Stay with this row'
    );
    await setMain(replacement);
    await expect(ranks).toHaveText(['2', '', '1']);
    await setMain(replacement, false);
    await expect(ranks).toHaveText(['', '', '']);
  });

  test('keeps ranks independent of the other list order and limits them to the assigned year', async ({
    page,
  }) => {
    const { api, main, other, previous, undated, select, rows, ranks } =
      await setup(page, { classic: true });
    await select(main);
    await expect(ranks).toHaveText(['1', '2', '3']);
    await select(other);
    await expect(ranks).toHaveText(['3', '', '1']);
    await reverse(page, api, other);
    await expect(rows.locator('.album-name')).toHaveText([
      'One',
      'Unranked',
      'Three',
    ]);
    await expect(ranks).toHaveText(['1', '', '3']);
    await select(previous);
    await expect(ranks).toHaveText(['']);
    await select(undated);
    await expect(ranks).toHaveText(['']);
    await select(main);
    await expect(rows.locator('.album-name')).toHaveText([
      'One',
      'Two',
      'Three',
    ]);
    await expect(ranks).toHaveText(['1', '2', '3']);
  });

  test('updates mobile badges when a previously opened main list changes', async ({
    page,
  }) => {
    const { api, main, other, select, setMain, ranks } = await setup(page);
    await select(main);
    await expect(ranks).toHaveText(['1', '2', '3']);
    await select(other);
    await expect(ranks).toHaveText(['3', '', '1']);
    await page.setViewportSize({ width: 390, height: 844 });
    const cards = page.locator('.mobile-album-list .album-card');
    const badges = cards.locator('.mobile-position-badge');
    await expect(badges).toHaveText(['3', '1']);
    await expect(cards.nth(1).locator('.mobile-position-badge')).toHaveCount(0);
    await expect(
      cards.first().getByRole('button', { name: 'Album actions' })
    ).toBeVisible();
    await reverse(page, api, main);
    await expect(badges).toHaveText(['1', '3']);
    await expect(badges.first()).toHaveAttribute('aria-label', 'Main list #1');
    await setMain(main, false);
    await expect(badges).toHaveCount(0);
    await setMain(main);
    await expect(badges).toHaveText(['1', '3']);
  });

  test.describe('account isolation', () => {
    const second = useTestAccount();
    test('never borrows another user’s rank for the same album and year', async ({
      page,
      browser,
    }) => {
      const { other, main, setMain, ranks } = await setup(page);
      await expect(ranks).toHaveText(['3', '', '1']);
      const items = await (
        await page.request.get(`/api/lists/${other}`)
      ).json();
      const { album_id, artist, album } = items[1];
      const secondPage = await browser.newPage();
      try {
        const api = await second.signIn(secondPage);
        const foreign = await createList(api, 'Second user', [
          { album_id, artist, album },
        ]);
        await markMain(api, foreign);
        await setMain(main, false);
        await expect(ranks).toHaveText(['', '', '']);
        await page.reload();
        await expect(ranks).toHaveText(['', '', '']);
        await setMain(main);
        await expect(ranks).toHaveText(['3', '', '1']);
      } finally {
        await secondPage.close();
      }
    });
  });
});
