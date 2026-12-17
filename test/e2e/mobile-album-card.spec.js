const { test, expect } = require('@playwright/test');
const { useTestAccount } = require('./test-account');

test.describe('Mobile album cards', () => {
  test.use({ hasTouch: true });
  const { id, signIn } = useTestAccount();
  const comments = 'Notes: https://example.org/review?a=1&b=2';

  async function openList(page) {
    const api = await signIn(page);
    const response = await api.post('/api/lists', {
      data: {
        name: `Mobile ${id}`,
        data: [
          {
            artist: `Artist ${id}`,
            album: 'Test album',
            comments,
            tracks: [
              { name: 'First', length: 120000 },
              { name: 'Second', length: 180000 },
            ],
          },
        ],
      },
    });
    expect(response.status()).toBe(201);
    const listId = (await response.json())._id;
    await page.reload();
    await page.locator(`#listNav [data-list-id="${listId}"]`).click();
    await expect(page.locator('.album-row .comment-text')).toHaveText(comments);
    await page.setViewportSize({ width: 390, height: 844 });
    const card = page.locator('.mobile-album-list .album-card');
    await expect(card).toBeVisible();
    return { api, listId, card };
  }

  test('title taps keep Add Album hidden until the sheet closes and comment URLs stay plain text', async ({
    page,
  }) => {
    const previews = [];
    await page.route('**/api/unfurl**', (route) => {
      previews.push(route.request().url());
      return route.fulfill({ json: {} });
    });
    const { card } = await openList(page);
    const fab = page.locator('#addAlbumFAB');
    const sheet = page.locator('[data-sheet-panel]');
    await expect(fab).toBeVisible();
    for (const target of [
      '[data-field="album-mobile-title"]',
      '[data-album-menu-btn]',
    ]) {
      await card.locator(target).tap();
      await expect(sheet).toHaveCount(1);
      await expect(sheet).toBeVisible();
      await expect(fab).toBeHidden();
      await sheet.locator('[data-action="cancel"]').tap();
      await expect(sheet).toHaveCount(0);
      await expect(fab).toBeVisible();
    }
    expect(previews).toEqual([]);
  });

  test('a cancelled swipe does not consume the next mouse click', async ({
    page,
  }) => {
    const { card } = await openList(page);
    const artist = card.locator('[data-field="artist-mobile-text"]');
    const { x, y } = await artist.boundingBox();
    const session = await page.context().newCDPSession(page);
    const touch = (type, touchPoints) =>
      session.send('Input.dispatchTouchEvent', { type, touchPoints });
    await touch('touchStart', [{ x: x + 5, y: y + 5 }]);
    await touch('touchMove', [{ x: x + 5, y: y + 40 }]);
    await touch('touchCancel', []);
    const sheet = page.locator('[data-sheet-panel]');
    await expect(sheet).toHaveCount(0);
    await artist.click();
    await expect(sheet).toBeVisible();
  });

  test('live picks enable playback, swap labels and durations, then clear both rows', async ({
    page,
  }) => {
    const { api, listId, card } = await openList(page);
    const [item] = await (
      await page.request.get(`/api/lists/${listId}`)
    ).json();
    const setPicks = async (primary, secondary) => {
      const result = await api.put(`/api/track-picks/${item._id}`, {
        data: { primary_track: primary, secondary_track: secondary },
      });
      expect(result.ok()).toBe(true);
    };
    const playable = card.locator('[data-track-play-btn="true"]');
    const labels = card.locator('[data-field$="track-mobile-text"]');
    const durations = card.locator(
      '[data-field$="track-mobile-duration"]:visible'
    );
    await expect(playable).toHaveCount(0);
    await setPicks('First', 'Second');
    await expect(labels).toHaveText(['First', 'Second']);
    await expect(durations).toHaveText(['(02:00)', '(03:00)']);
    await setPicks('Second', 'First');
    await expect(labels).toHaveText(['Second', 'First']);
    await expect(durations).toHaveText(['(03:00)', '(02:00)']);
    await expect(playable.first()).toHaveAttribute(
      'data-track-identifier',
      'Second'
    );
    await expect(playable.last()).toHaveAttribute(
      'data-track-identifier',
      'First'
    );
    await playable.last().tap();
    await expect(page.locator('#serviceSelectModal')).toBeVisible();
    await page.locator('#serviceCancelBtn').tap();
    await setPicks(null, null);
    await expect(labels).toHaveText(['Pick track', '']);
    await expect(durations).toHaveCount(0);
    await expect(playable).toHaveCount(0);
  });
});
