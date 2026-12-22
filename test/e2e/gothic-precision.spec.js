const { test, expect } = require('@playwright/test');
const { useTestAccount, reloadWithSidebar } = require('./test-account');
const {
  gothicPlayerComponent,
} = require('../../templates/gothic-player-component');
const {
  gothicHeaderComponent,
} = require('../../templates/gothic-header-component');

async function renderGothic(page, content) {
  await page.goto('/login');
  await page.setContent(`
    <html data-ui="gothic">
      <link rel="stylesheet" href="/styles/global.css">
      <link rel="stylesheet" href="/styles/app.css">
      <body>${content}</body>
    </html>`);
}

test('rail gems keep their solid interiors over light and dark content', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await renderGothic(
    page,
    `
    ${gothicHeaderComponent()}
    <div id="content" style="position:relative;height:360px">
      <div class="g-rule g-list-head-rule" style="width:360px;margin:auto"></div>
    </div>
    ${gothicPlayerComponent()}`
  );

  // Compare the same two interior pixels without font or edge antialiasing.
  async function sample(selector, color, offset = 0) {
    await page.locator('#content').evaluate((el, bg) => {
      el.style.background = bg;
    }, color);
    const box = await page.locator(selector).boundingBox();
    return page.screenshot({
      clip: {
        x: box.x + box.width / 2 - 1,
        y: box.y + box.height / 2 + offset,
        width: 2,
        height: 1,
      },
    });
  }
  // The bottom half of the header gem overlaps scrolling content.
  const header = await page.locator('.g-header').boundingBox();
  const belowHeader = header.height / 2 + 1;
  const mobile = await sample('.g-header', 'white', belowHeader);
  expect(await sample('.g-header', 'black', belowHeader)).toEqual(mobile);

  // At this width the footer has three tiles, with a gem in the middle.
  await page.setViewportSize({ width: 1400, height: 800 });
  await page
    .locator('#spotifyMiniplayer')
    .evaluate((el) => el.classList.remove('hidden'));
  expect(await sample('.g-player-rail', 'white', -2)).toEqual(mobile);
  expect(await sample('.g-list-head-rule', 'black')).toEqual(mobile);
  expect(await sample('.g-list-head-rule', 'white')).toEqual(mobile);
});

test('play/pause stays centered under the footer rail across desktop widths', async ({
  page,
}) => {
  await renderGothic(page, gothicPlayerComponent());
  await page.evaluate(() => {
    document.querySelector('#spotifyMiniplayer').classList.remove('hidden');
    document.querySelector('#miniplayerNotConnected').classList.add('hidden');
    document.querySelector('#miniplayerActive').classList.remove('hidden');
    document.querySelector('#miniplayerTrack').textContent =
      'Long title '.repeat(10);
  });

  for (const width of [1024, 1280, 1699, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    const rail = await page.locator('.g-player-rail').boundingBox();
    const play = await page.locator('#miniplayerPlayPause').boundingBox();
    expect(play.x + play.width / 2).toBeCloseTo(rail.x + rail.width / 2, 1);
  }
});

test.describe('Gothic Precision', () => {
  const { id, signIn } = useTestAccount();

  async function openList(page, comments = '') {
    const api = await signIn(page);
    const created = await api.post('/api/lists', {
      data: {
        name: 'Gothic list',
        year: 2025,
        data: [{ artist: id, album: 'One', comments }],
      },
    });
    expect(created.status()).toBe(201);
    const listId = (await created.json())._id;
    // Complete year setup before reload so the onboarding dialog is not due.
    const main = await api.post(`/api/lists/${listId}/main`, {
      data: { isMain: true },
    });
    expect(main.ok()).toBe(true);
    await reloadWithSidebar(page);
    const nav = page.locator('#listNav');
    const button = nav.locator(`[data-list-id="${listId}"]`);
    await button.click();
    return { nav, button, listId };
  }

  test('desktop list details fade gradually and return when scrolling back', async ({
    page,
  }) => {
    await openList(page);
    await page.locator('.album-rows-container').evaluate((rows) => {
      rows.style.minHeight = '150vh';
    });
    const scroll = (top) =>
      page.locator('#albumContainer').evaluate((el, y) => {
        el.scrollTop = y;
      }, top);
    const details = page.locator('.g-list-head-eyebrow');
    const controls = page.locator(
      '.g-list-head-title-line, .g-list-head-actions'
    );
    const opacity = (locator) =>
      locator.evaluateAll((els) =>
        els.map((el) => Number(window.getComputedStyle(el).opacity))
      );
    await scroll(12);
    await expect
      .poll(() => opacity(details))
      .toEqual([expect.closeTo(0.71, 1)]);
    await scroll(32);
    await expect(details).toBeHidden();
    await expect
      .poll(() => opacity(controls))
      .toEqual([expect.closeTo(0.61, 1), expect.closeTo(0.61, 1)]);
    await scroll(60);
    await expect(controls.first()).toBeHidden();
    await expect(controls.last()).toBeHidden();
    await scroll(0);
    await expect(details).toHaveCSS('opacity', '1');
    await expect.poll(() => opacity(controls)).toEqual([1, 1]);
  });

  test('switching list header actions closes the previous menu and its submenu', async ({
    page,
  }) => {
    const { button } = await openList(page);
    const columns = page.getByRole('button', { name: 'Columns', exact: true });
    const options = page.getByRole('button', { name: 'List options' });
    const dropdown = page.locator('.column-toggle-dropdown');
    const menu = page.locator('#contextMenu');
    const downloads = page.locator('#downloadListSubmenu');

    await columns.click();
    await expect(dropdown).toBeVisible();
    await options.click();
    await expect(menu).toBeVisible();
    await expect(dropdown).toBeHidden();
    await page.locator('#downloadListOption').hover();
    await expect(downloads).toBeVisible();
    await columns.click();
    await expect(dropdown).toBeVisible();
    await expect(menu).toBeHidden();
    await expect(downloads).toBeHidden();

    await button.click({ button: 'right' });
    await expect(menu).toBeVisible();
    await expect(dropdown).toBeHidden();
    await columns.press('Enter');
    await expect(menu).toBeHidden();
    await expect(dropdown).toBeVisible();
    await page.locator('[data-g-add-album]').click();
    await expect(page.locator('#addAlbumModal')).toBeVisible();
    await expect(dropdown).toBeHidden();
  });

  test('sidebar disclosures, community navigation and column changes preserve the current rows', async ({
    page,
  }) => {
    const comments = 'A long album comment that needs a tooltip. '
      .repeat(5)
      .trim();
    const { nav, button, listId } = await openList(page, comments);
    const comment = page.locator('.album-row .comment-text');
    await expect(comment).toHaveText(comments);
    const original = await button.elementHandle();
    const group = nav
      .locator('.group-section')
      .filter({ has: page.locator(`[data-list-id="${listId}"]`) });
    const toggle = group.locator('.group-header-btn');
    await toggle.click();
    await expect(group.locator('.group-lists')).toHaveJSProperty('inert', true);
    await button.evaluate((element) => element.focus());
    await expect(toggle).toBeFocused();
    await toggle.click();
    await expect(group.locator('.group-lists')).toHaveJSProperty(
      'inert',
      false
    );
    const community = nav.locator('[data-community-root-toggle]');
    await community.click();
    await expect(community).toBeFocused();
    await expect(community).toHaveAttribute('aria-expanded', 'true');
    expect(await original.evaluate((node) => node.isConnected)).toBe(true);
    await page.locator('.g-list-head-columns').click();
    const checkbox = page.locator(
      '.column-toggle-dropdown [data-column-id="comment"]'
    );
    await checkbox.uncheck();
    await expect(comment).toBeHidden();
    await page.locator('.column-toggle-reset').click();
    await expect(checkbox).toBeChecked();
    await page.keyboard.press('Escape');
    await comment.hover();
    await expect(comment).toHaveAttribute('data-comment', comments);
  });

  test('search options replace the results and switching to About dismisses search', async ({
    page,
  }) => {
    await signIn(page);
    const toggle = page.locator('#albumSearchToggle');
    const input = page.locator('#albumSearchInput');
    const results = page.locator('#albumSearchResults');
    const options = page.locator('#albumSearchOptions');
    await toggle.click();
    await input.fill('Opeth');
    await expect(results).toBeVisible();
    await page.locator('#albumSearchOptionsBtn').click();
    await expect(options).toBeVisible();
    await expect(results).toBeHidden();
    await options.locator('input').first().click();
    await expect(options).toBeVisible();
    const refreshed = page.waitForRequest('**/api/search/albums?*fields=meta*');
    await page.locator('#albumSearchOptionsBtn').click();
    await refreshed;
    await expect(options).toBeHidden();
    await expect(results).toBeVisible();
    await page.locator('#aboutButton').click();
    await expect(page.locator('#aboutModal')).toBeVisible();
    await expect(options).toBeHidden();
    await expect(results).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Escape');
    await toggle.click();
    await expect(input).toHaveValue('Opeth');
    await expect(results).toBeVisible();
    // Wait for the field to finish expanding before comparing the two widths.
    await input.hover();
    const field = page.locator('#albumSearchContainer');
    await expect(results).toHaveCSS(
      'width',
      await field.evaluate((el) => `${el.offsetWidth}px`)
    );
  });

  test('a slow About load does not open over Settings', async ({ page }) => {
    await signIn(page);
    const about = page.locator('#aboutModal');
    const settings = page.locator('#settingsDrawer');
    const delayed = Promise.withResolvers();
    await page.route('**/about-modal-*.js', delayed.resolve);
    await page.locator('#aboutButton').click();
    const route = await delayed.promise;
    await page.locator('#newSettingsButton').click();
    await expect(settings).toBeVisible();
    await route.continue();
    await expect(page.locator('#aboutModalTitle')).toBeAttached();
    await expect(about).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
    await page.locator('#aboutButton').click();
    await expect(about).toBeVisible();
  });

  test('search options keep the empty field open and Escape returns focus', async ({
    page,
  }) => {
    await signIn(page);
    await page.locator('#albumSearchToggle').click();
    const options = page.locator('#albumSearchOptionsBtn');
    await options.click();
    await page.locator('#albumSearchOptions input').first().click();
    await expect(page.locator('#albumSearchInput')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#albumSearchOptions')).toBeHidden();
    await expect(options).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(
      page.locator('#albumSearchOptions input').first()
    ).toBeFocused();
    await page.keyboard.press('Escape');
    await page.locator('#albumSearchInput').focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('#albumSearchToggle')).toBeFocused();
  });

  test('a selected accent tints the header hexagon frame immediately and after reload', async ({
    page,
  }) => {
    await signIn(page);
    // The hexagon's edge is the button's ::before layer.
    const button = page.locator('#aboutButton');
    const frameColor = () =>
      button.evaluate(async (el) => {
        await Promise.all(
          el
            .getAnimations({ subtree: true })
            .map((animation) => animation.finished)
        );
        return globalThis.getComputedStyle(el, '::before').backgroundColor;
      });
    const original = await frameColor();

    await page.locator('#newSettingsButton').click();
    await page.locator('.settings-nav-item[data-category="visual"]').click();
    await expect(page.locator('#timeFormatSelect')).toBeVisible();
    await expect(page.locator('#dateFormatSelect')).toBeVisible();
    await expect(page.locator('#uiVariantSelect')).toHaveCount(0);
    const frost = page.getByRole('button', { name: 'Frost', exact: true });
    await frost.click();
    await expect(frost).toHaveAttribute('aria-pressed', 'true');
    const tinted = await frameColor();
    expect(tinted).not.toBe(original);

    await page.reload();
    await expect.poll(frameColor).toBe(tinted);
  });

  test('phone settings stays open under a dismissed dialog and restores focus on close', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page);
    const settings = page.locator('#newSettingsButton');
    await settings.click();
    await page.locator('[data-settings-section="account"]').click();
    const changePassword = page.locator('#changePasswordBtn');
    await changePassword.click();
    await expect(page.locator('#currentPasswordInput')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(changePassword).toBeFocused();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe(
      'hidden'
    );
    await page.keyboard.press('Escape');
    await expect(page.locator('#settingsDrawer')).toBeHidden();
    await expect(settings).toBeFocused();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
  });

  test('AOTY keeps all voters while updating ranks and scores in place and links to About', async ({
    page,
  }) => {
    await signIn(page);
    const voter = (username, points, position) => ({
      username,
      points,
      position,
    });
    const album = (albumId, rank, voters) => ({
      albumId,
      rank,
      album: albumId,
      artist: 'Band',
      coverImage: '/favicon.png',
      voters,
      averagePosition:
        voters.reduce((sum, v) => sum + v.position, 0) / voters.length,
      totalPoints: voters.reduce((sum, v) => sum + v.points, 0),
    });
    const albums = [
      album('A', 1, [voter('Ola', 5, 1), voter('Ada', 2, 3)]),
      // Excluding a vote outside the top 40 changes the average but not points.
      album('B', 2, [voter('Ada', 4, 1), voter('Ola', 0, 41)]),
      album('C', 3, [voter('Ola', 1, 4)]),
    ];
    await page.route('**/api/aggregate-list/2025**', (route) =>
      route.fulfill({
        json: { revealed: true, data: { albums } },
      })
    );
    await page.goto('/aggregate-list/2025');
    const row = page.locator('[data-key="id:A"]');
    const image = await row.locator('img').elementHandle();
    const otherAverage = page.locator('[data-key="id:B"] .agg-avg');
    const ola = page.getByRole('button', { name: 'Ola' });
    const reset = page.getByRole('button', { name: 'Reset' });
    const expectCard = async (points, average) => {
      await expect(row.locator('.agg-voter-name')).toHaveText(['Ola', 'Ada']);
      await expect(row.locator('.agg-points')).toHaveText([points, points]);
      await expect(row.locator('.agg-avg')).toHaveText(average);
      await expect(row.locator('.agg-meta')).toHaveText(
        `${points} pts·${average}`
      );
    };

    await ola.click();
    await expect(page.locator('.agg-title')).toHaveText(['B', 'A']);
    await expect(row.locator('.agg-delta')).toHaveText('▼1');
    await expectCard('2', 'avg 3rd·1 list');
    await expect(otherAverage).toHaveText('avg 1st·1 list');

    // Reset while the original row still exists, before testing the empty list.
    await reset.click();
    await expect(row.locator('.agg-delta')).toBeEmpty();
    await expectCard('7', 'avg 2nd·2 lists');
    await expect(otherAverage).toHaveText('avg 21st·2 lists');
    expect(await image.evaluate((img) => img.isConnected)).toBe(true);

    await page.getByRole('button', { name: 'Ada' }).click();
    await expect(row.locator('.position-badge')).toHaveText('1');
    await expectCard('5', 'avg 1st·1 list');
    await ola.click();
    await expect(page.locator('.agg-empty')).toBeVisible();
    await reset.click();
    await expect(page.locator('.agg-title')).toHaveText(['A', 'B', 'C']);
    await expectCard('7', 'avg 2nd·2 lists');
    await expect(page.locator('#newSettingsButton')).toHaveAttribute(
      'href',
      '/#settings'
    );
    await page.locator('#aboutButton').click();
    await expect(page.locator('#aboutModal')).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });

  test('the sidebar opens a revealed AOTY read-only in the app', async ({
    page,
  }) => {
    await page.route('**/api/revealed-years', (route) =>
      route.fulfill({ json: { years: [{ year: 2025, totalAlbums: 2 }] } })
    );
    const voters = [
      { username: 'Ola', points: 5, position: 1 },
      { username: 'Ada', points: 4, position: 2 },
    ];
    const albums = ['A', 'B'].map((albumId, i) => ({
      albumId,
      rank: i + 1,
      album: albumId,
      artist: 'Band',
      coverImage: '/favicon.png',
      voters,
      averagePosition: 1.5,
      totalPoints: 9 - i,
    }));
    await page.route('**/api/aggregate-list/2025', (route) =>
      route.fulfill({
        json: { revealed: true, data: { participantCount: 2, albums } },
      })
    );
    await signIn(page);
    const entry = page.locator('#listNav [data-aoty-year="2025"]');
    await entry.click();
    await expect(entry).toHaveAttribute('aria-current', 'page');
    const head = page.locator('#albumContainer .g-list-head');
    await expect(head.locator('.g-list-head-title')).toHaveText(
      'Album of the Year'
    );
    await expect(head.locator('.g-list-head-eyebrow')).toHaveText(
      '2025·2 lists·2 albums'
    );
    await expect(head.locator('[data-g-add-album]')).toHaveCount(0);
    await expect(page.locator('#albumContainer .agg-title')).toHaveText([
      'A',
      'B',
    ]);
    await page.getByRole('button', { name: 'Ola' }).click();
    await expect(
      page.locator('#albumContainer .agg-filter-reset')
    ).toBeVisible();
    expect(page.url()).not.toContain('?');
  });
});
