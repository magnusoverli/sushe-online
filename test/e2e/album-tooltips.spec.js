const { test, expect } = require('@playwright/test');
const { useTestAccount } = require('./test-account');

const year = 2026;
const description = 'A long description of the recording. '.repeat(45);
const albums = Array.from({ length: 12 }, (_, index) => ({
  artist: 'Artist',
  album: `Record ${index}`,
  summary: description,
  taxonomy: { rym: { primary_genres: ['Rock'], descriptors: ['Melodic'] } },
  recommended_by: 'Listener',
  reasoning: description,
}));

async function setPlayer(page, visible) {
  const player = page.locator('footer#spotifyMiniplayer');
  await player.evaluate(
    (el, show) => el.classList.toggle('hidden', !show),
    visible
  );
  await expect(player).toBeVisible({ visible });
}

async function checkPlacement(page, trigger, { left = false } = {}) {
  await trigger.hover();
  const tooltip = page.locator('.summary-tooltip.visible');
  await expect(tooltip).toBeVisible();
  const badge = await trigger.boundingBox();
  const panel = await tooltip.boundingBox();
  const rail = await page.locator('.g-player-rail').boundingBox();
  expect(panel.x).toBeCloseTo(
    left ? badge.x - panel.width - 8 : badge.x + badge.width + 8
  );
  expect(panel.y).toBeCloseTo(Math.min(badge.y, rail.y - panel.height));
  expect(panel.y + panel.height).toBeLessThanOrEqual(rail.y);
  return tooltip;
}

test.describe('Desktop album tooltips', () => {
  const { signIn } = useTestAccount();

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 800 });
    const api = await signIn(page);
    const created = await api.post('/api/lists', {
      data: {
        year,
        name: 'Listening',
        data: [{ artist: 'Artist', album: 'Record' }],
      },
    });
    expect(created.status()).toBe(201);
    const listId = (await created.json())._id;
    await api.post('/api/lists/setup-dismiss');
    await page.route('**/api/app-bootstrap*', async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      await route.fulfill({
        response,
        json: { ...json, recommendationYears: [year] },
      });
    });
    await page.route(`**/api/lists/${listId}*`, (route) =>
      route.fulfill({
        json: albums.map((album, i) => ({
          ...album,
          _id: `item-${i}`,
          album_id: `album-${i}`,
        })),
      })
    );
    await page.route(`**/api/recommendations/${year}`, (route) =>
      route.fulfill({ json: { recommendations: albums, locked: false } })
    );
    // These rows are fixtures. A live shared-view refresh can replace them
    // between hovering a badge and scrolling its tooltip.
    await page.routeWebSocket('**/socket.io/**', () => {});
    await page.reload();
    await page.locator(`#listNav [data-list-id="${listId}"]`).click();
    await expect(page.locator('.summary-badge')).toHaveCount(albums.length);
    await setPlayer(page, true);
  });

  test('only lifts overlapping summary, taxonomy and recommendation panels', async ({
    page,
  }) => {
    await checkPlacement(page, page.locator('.summary-badge').first());
    for (const selector of [
      '.summary-badge',
      '.taxonomy-trigger',
      '.recommendation-badge',
    ]) {
      const trigger = page.locator(selector).last();
      await trigger.evaluate((el) => el.scrollIntoView({ block: 'end' }));
      await checkPlacement(page, trigger);
    }
  });

  test('a short window keeps the summary scrollable as the player appears', async ({
    page,
  }) => {
    await setPlayer(page, false);
    await page.setViewportSize({ width: 1440, height: 460 });
    const trigger = page.locator('.summary-badge').first();
    await trigger.hover();
    const panel = page.locator('.summary-tooltip.visible');
    await expect(panel).toBeVisible();
    const before = await panel.boundingBox();
    expect(before.y + before.height).toBeCloseTo(460 - 16);
    await setPlayer(page, true);
    const rail = await page.locator('.g-player-rail').boundingBox();
    await expect
      .poll(async () => {
        const box = await panel.boundingBox();
        return box.y + box.height;
      })
      .toBeCloseTo(rail.y);
    const after = await panel.boundingBox();
    expect(after.x).toBe(before.x);
    expect(after.y).toBe(16);
    expect(
      await panel
        .locator('.summary-tooltip-content')
        .evaluate((el) => el.scrollHeight > el.clientHeight)
    ).toBe(true);
  });

  test('recommendation reasoning keeps its left-side placement and scrolls above the player', async ({
    page,
  }) => {
    await page
      .locator(`#listNav [data-recommendations-year="${year}"]`)
      .click();
    const button = page.locator('.view-reasoning-btn').last();
    await button.evaluate((el) => el.scrollIntoView({ block: 'end' }));
    const panel = await checkPlacement(page, button, { left: true });
    const content = panel.locator('.summary-tooltip-content');
    await content.hover();
    await page.mouse.wheel(0, 120);
    await expect
      .poll(() => content.evaluate((el) => el.scrollTop))
      .toBeGreaterThan(0);
    await expect(panel).toBeVisible();
  });
});
