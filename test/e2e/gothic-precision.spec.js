const { test, expect } = require('@playwright/test');
const { useTestAccount } = require('./test-account');

test.describe('Gothic Precision', () => {
  const { id, signIn } = useTestAccount();

  test('sidebar disclosures, community navigation and column changes preserve the current rows', async ({
    page,
  }) => {
    const api = await signIn(page);
    const comments = 'A long album comment that needs a tooltip. '
      .repeat(5)
      .trim();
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
    await page.reload();
    const nav = page.locator('#listNav');
    const button = nav.locator(`[data-list-id="${listId}"]`);
    await button.click();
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
