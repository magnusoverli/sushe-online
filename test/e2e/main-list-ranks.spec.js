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

  async function setup(page, names = ['One', 'Two', 'Three']) {
    const api = await signIn(page);

    const create = createList.bind(null, api);
    const record = (album) => ({
      album,
      artist: `Artist ${id}`,
      release_date: '2024-02-01',
    });
    const main = await create('Ranked', names.map(record));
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

  for (const mobile of [false, true]) {
    test(`previews ranks before drop on ${mobile ? 'mobile' : 'desktop'}`, async ({
      page,
    }) => {
      const { main, select, ranks } = await setup(page);
      await select(main);
      await expect(ranks).toHaveText(['1', '2', '3']);
      if (mobile) await page.setViewportSize({ width: 390, height: 844 });
      const rows = page.locator(
        mobile
          ? '#albumContainer .album-card-wrapper'
          : '#albumContainer .album-row'
      );
      const rank = '[data-position-element]';
      await expect(rows.locator(rank)).toHaveText(['1', '2', '3']);
      await page.waitForFunction(
        () => document.getElementById('albumContainer')._sortable
      );
      const first = await rows.first().boundingBox();
      const last = await rows.last().boundingBox();
      const x = first.x + first.width * 0.35;
      const writes = [];
      page.on('request', (request) => {
        if (request.url().endsWith('/reorder')) writes.push(request.url());
      });
      const startY = first.y + first.height / 2;
      const dragY = startY + 12;
      await page.mouse.move(x, startY);
      await page.mouse.down();
      await page.mouse.move(x, dragY, { steps: 3 });
      const preview = page.locator(
        mobile
          ? '.sortable-ghost-layer .sortable-fallback [data-position-element]'
          : '.album-rank-dragging [data-position-element]'
      );
      await expect(preview).toBeVisible();
      if (!mobile) {
        const dragged = page.locator('.album-rank-dragging');
        await expect(dragged).toHaveAttribute('data-index', '0');
        await expect(dragged).toHaveCSS('opacity', '0.9');
        await page.mouse.move(x, dragY + 12);
        await expect
          .poll(async () => {
            const number = await preview.boundingBox();
            const cover = await dragged.locator('.cover-cell').boundingBox();
            return Math.max(
              Math.abs(
                number.y + number.height / 2 - cover.y - cover.height / 2
              ),
              Math.abs(cover.y + cover.height / 2 - dragY - 12)
            );
          })
          .toBeLessThan(2);
      }
      // Keep moving over the target while Sortable animates the previous swap.
      async function moveToRank(y, expected) {
        await page.mouse.move(x, y, { steps: 8 });
        let offset = 0;
        await expect
          .poll(async () => {
            await page.mouse.move(x + offset, y);
            offset = 1 - offset;
            return (await preview.textContent()).trim();
          })
          .toBe(String(expected));
      }
      await moveToRank(last.y + last.height * 0.85, 3);
      if (!mobile) {
        // The moving album is the original row, including its live number.
        expect(await page.locator('.album-row .cover-cell').count()).toBe(3);
      }
      await expect(rows.locator(rank)).toHaveText(
        mobile ? ['1', '2', '3'] : ['3', '1', '2']
      );
      await expect(
        mobile ? rows.last().locator('.album-card') : rows.first()
      ).toHaveAttribute('data-index', '0');
      if (mobile)
        await expect(preview).toHaveAttribute('style', /medal-bronze/);
      // Reverse direction without releasing the pointer.
      await moveToRank(first.y + first.height * 1.4, 2);
      await expect(rows.locator(rank)).toHaveText(
        mobile ? ['1', '2', '3'] : ['2', '1', '3']
      );
      if (mobile)
        await expect(preview).toHaveAttribute('style', /medal-silver/);
      expect(writes).toHaveLength(0);
      await page.mouse.up();
      await expect(preview).toHaveCount(0);
      if (!mobile) await expect(rows.nth(1)).toHaveCSS('opacity', '1');
      await expect(rows.locator(rank)).toHaveText(['1', '2', '3']);
      await expect.poll(() => writes.length).toBe(1);
    });
  }

  test('fast ranked drags keep one row through scrolling, reversal and Escape', async ({
    page,
  }) => {
    const names = Array.from({ length: 40 }, (_, i) => 'Record ' + i);
    const { main, select, rows, ranks } = await setup(page, names);
    await select(main);
    await expect(rows).toHaveCount(names.length);
    await page.waitForFunction(
      () => document.getElementById('albumContainer')._sortable
    );
    const scroller = page.locator('#albumContainer');
    const bounds = await scroller.boundingBox();
    const first = await rows.first().boundingBox();
    const x = first.x + first.width / 3;
    const y = first.y + first.height / 2;
    const dragged = page.locator('.album-rank-dragging');
    const writes = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/reorder')) writes.push(request.url());
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    const numeral = await ranks
      .first()
      .evaluateHandle((cell) => cell.firstChild);
    await page.mouse.move(x, y + 3 * first.height);
    await expect(dragged.locator('.position-cell')).toHaveText('4');
    expect(
      await numeral.evaluate((node) => node.isConnected && node.nodeValue)
    ).toBe('4');
    await numeral.dispose();
    await page.mouse.move(x, y + first.height);
    await expect(dragged.locator('.position-cell')).toHaveText('2');
    const edge = bounds.y + bounds.height - 15;
    await page.mouse.move(x, edge);
    await expect
      .poll(() => scroller.evaluate((el) => el.scrollTop))
      .toBeGreaterThan(first.height * 2);
    await page.mouse.move(x, bounds.y + bounds.height / 2);
    await expect(dragged).toHaveAttribute('data-index', '0');
    await expect(page.locator('.album-row')).toHaveCount(names.length);
    await expect
      .poll(() =>
        ranks.evaluateAll((nodes) =>
          nodes.map((node) => Number(node.textContent)).sort((a, b) => a - b)
        )
      )
      .toEqual(names.map((_, i) => i + 1));
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(dragged).toHaveCount(0);
    await expect(rows.first()).toHaveCSS('opacity', '1');
    await expect(rows.first()).toHaveAttribute('data-index', '0');
    await expect(ranks).toHaveText(names.map((_, i) => String(i + 1)));
    expect(writes).toHaveLength(0);
  });

  test('a quick release commits the final pointer position across the starting rank', async ({
    page,
  }) => {
    const { main, select, rows, ranks } = await setup(page);
    await select(main);
    await expect(ranks).toHaveText(['1', '2', '3']);
    const middle = await rows.nth(1).boundingBox();
    const x = middle.x + middle.width / 3;
    const y = middle.y + middle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + middle.height);
    await expect(
      page.locator('.album-rank-dragging .position-cell')
    ).toHaveText('3');
    const saved = page.waitForRequest((request) =>
      request.url().endsWith('/reorder')
    );
    await page.mouse.move(x, y - middle.height);
    await page.mouse.up();
    await saved;
    await expect(rows.first().locator('.album-name')).toHaveText('Two');
    await expect(ranks).toHaveText(['1', '2', '3']);
  });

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
      await setup(page);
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
