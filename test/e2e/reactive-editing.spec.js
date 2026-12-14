const { test, expect } = require('@playwright/test');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const { randomUUID } = require('node:crypto');
const { sessionApi } = require('./session-api');

function captureListEvents(page) {
  const events = [];
  page.on('websocket', (socket) => {
    socket.on('framereceived', ({ payload }) => {
      const text = String(payload);
      if (!text.startsWith('42[')) return;
      const [event, data] = JSON.parse(text.slice(2));
      if (event === 'list:updated' || event === 'list:reordered') {
        events.push({ event, ...data });
      }
    });
  });
  return events;
}

test.describe('Live album editing', () => {
  test.skip(!process.env.DATABASE_URL, 'Requires the local test database');
  let pool;
  const id = randomUUID();
  const email = `reactive-${id}@example.com`;
  const password = 'ReactiveTest123!';

  test.beforeEach(async () => {
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await pool.query(
      `INSERT INTO users (_id, email, username, hash, role, approval_status, created_at, updated_at)
      VALUES ($1, $2, $3, $4, 'user', 'approved', NOW(), NOW())`,
      [id, email, `reactive-${id.slice(0, 8)}`, await bcrypt.hash(password, 12)]
    );
  });
  test.afterEach(async () => {
    if (!pool) return;
    await pool.query('DELETE FROM users WHERE _id = $1', [id]);
    await pool.end();
  });

  async function signIn(page) {
    await page.goto('/login');
    await page.fill('input[name="email"]', email);
    await page.fill('input[name="password"]', password);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/$/);
    return sessionApi(page);
  }

  test('By Month appears only while a year has a release with a known month', async ({
    page,
  }) => {
    const api = await signIn(page);
    const created = await api.post('/api/lists', {
      data: {
        name: 'Partial dates',
        year: 2025,
        data: [
          { artist: id, album: 'Year only', release_date: '2025' },
          { artist: id, album: 'Different year', release_date: '2024-03-01' },
        ],
      },
    });
    expect(created.status()).toBe(201);
    const listId = (await created.json())._id;
    const [item] = await (
      await page.request.get(`/api/lists/${listId}`)
    ).json();
    const setDate = async (release_date) => {
      const result = await api.patch('/api/albums/batch-update', {
        data: { updates: [{ albumId: item.album_id, release_date }] },
      });
      expect(result.ok()).toBe(true);
    };

    const connected = page.waitForResponse('**/api/lists');
    await page.reload();
    await connected;
    const source = page.locator(`#listNav [data-list-id="${listId}"]`);
    const toggles = page.locator('[data-months-year="2025"]');
    await expect(source).toBeVisible();
    await expect(toggles).toHaveCount(0);
    await setDate('2025-04-17');
    await expect(toggles).toHaveCount(2);
    await page.locator('#listNav [data-months-year="2025"]').click();
    await expect(
      page.locator('#listNav [data-release-month="2025-4"]')
    ).toBeVisible();
    await source.click();
    await expect(page.locator('.album-rows-container .album-row')).toHaveCount(
      2
    );
    await setDate('2025');
    await expect(toggles).toHaveCount(0);
    await expect(source).toBeVisible();
  });

  test('release months use regular read-only rows and cards, outside the extension list catalog', async ({
    page,
  }, testInfo) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const api = await signIn(page);
    const release = (album, date) => ({
      artist: `Artist ${id}`,
      album,
      release_date: `2026-${date}`,
    });
    const create = async (name, data) => {
      const result = await api.post('/api/lists', {
        data: { year: 2026, name, data },
      });
      expect(result.status()).toBe(201);
      return (await result.json())._id;
    };
    const main = await create('Ranked', [
      release('January', '01-20'),
      { ...release('Late', '03-22'), comments: 'Main notes' },
      release('Early', '03-02'),
    ]);
    const items = await (await page.request.get(`/api/lists/${main}`)).json();
    const other = await create('Others', [
      release('Mid', '03-15'),
      {
        ...release('Late', '03-22'),
        album_id: items[1].album_id,
        comments: 'Other notes',
      },
      release('First', '03-01'),
    ]);
    const setMain = await api.post(`/api/lists/${main}/main`, {
      data: { isMain: true },
    });
    expect(setMain.ok()).toBe(true);
    await page.reload();
    const nav = page.locator('#listNav');
    await nav.locator(`[data-list-id="${main}"]`).click();
    const rows = page.locator(
      '#albumContainer .album-rows-container .album-row'
    );
    await expect(rows).toHaveCount(3);
    const columns = await page.locator('.album-header > div').allTextContents();
    const toggle = nav.getByRole('button', { name: 'By Month' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(nav.locator('[data-release-month] .sidebar-label')).toHaveText(
      ['January', 'March']
    );
    const march = nav.locator('[data-release-month="2026-3"]');
    await expect(march.locator('.sidebar-count')).toHaveText('4');
    await march.click();
    await expect(march).toHaveAttribute('aria-current', 'page');
    await expect(rows.locator('.album-name')).toHaveText([
      'Late',
      'Early',
      'First',
      'Mid',
    ]);
    await expect(rows.locator('.position-cell')).toHaveText(['2', '3', '', '']);
    await expect(rows.first().locator('.comment-text')).toHaveText(
      'Main notes'
    );
    expect(await page.locator('.album-header > div').allTextContents()).toEqual(
      columns
    );
    await expect(page.locator('#addAlbumFAB')).toBeHidden();
    await page.screenshot({
      path: testInfo.outputPath('month-desktop.png'),
      animations: 'disabled',
    });
    await rows.first().locator('.comment-cell').click();
    await expect(rows.locator('textarea')).toHaveCount(0);
    await rows.first().click({ button: 'right' });
    await expect(page.locator('#editAlbumOption')).toBeHidden();
    expect(
      await page
        .locator('#albumContainer')
        .evaluate((el) => Boolean(el._sortable))
    ).toBe(false);
    expect(
      Object.keys(await (await page.request.get('/api/lists')).json()).sort()
    ).toEqual([main, other].sort());
    // Change the source outside the UI while the month stays selected.
    const changeSource = (data) =>
      api.put(`/api/lists/${main}`, { data: { data } });
    expect(
      (
        await changeSource(
          [...items].reverse().concat(release('July', '07-03'))
        )
      ).ok()
    ).toBe(true);
    const july = nav.locator('[data-release-month="2026-7"]');
    await expect(july).toBeVisible();
    await expect(rows.locator('.album-name')).toHaveText([
      'Early',
      'Late',
      'First',
      'Mid',
    ]);
    await expect(rows.locator('.position-cell')).toHaveText(['1', '2', '', '']);
    expect((await changeSource(items)).ok()).toBe(true);
    await expect(july).toHaveCount(0);
    await expect(rows.locator('.album-name')).toHaveText([
      'Late',
      'Early',
      'First',
      'Mid',
    ]);
    await nav.locator(`[data-list-id="${other}"]`).click({ button: 'right' });
    await page.locator('#toggleMainOption').click();
    await expect(rows.locator('.album-name')).toHaveText([
      'Mid',
      'Late',
      'First',
      'Early',
    ]);
    await expect(rows.locator('.position-cell')).toHaveText([
      '1',
      '2',
      '3',
      '',
    ]);
    await page.setViewportSize({ width: 390, height: 844 });
    const cards = page.locator('.mobile-album-list .album-card');
    await expect(cards).toHaveCount(4);
    await expect(cards.locator('[data-album-menu-btn]')).toHaveCount(0);
    await expect(cards.locator('.mobile-position-badge')).toHaveText([
      '1',
      '2',
      '3',
    ]);
    await expect(page.locator('#mobileCurrentListName')).toHaveText(
      'March 2026'
    );
    await expect(page.locator('#toast')).not.toHaveClass(/\bshow\b/);
    await page.screenshot({
      path: testInfo.outputPath('month-mobile.png'),
      animations: 'disabled',
    });
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page.locator('#mobileListNav [data-release-month="2026-1"]').click();
    await expect(cards).toHaveCount(1);
    await expect(page.locator('#addAlbumFAB')).toBeHidden();
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page.locator(`#mobileListNav [data-list-id="${main}"]`).click();
    await expect(cards.locator('[data-album-menu-btn]')).toHaveCount(3);
    await expect(page.locator('#addAlbumFAB')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('reconciles picks, reordering, remote clearing, editor drafts and breakpoint changes', async ({
    page,
  }, testInfo) => {
    const errors = [];
    const originEvents = captureListEvents(page);
    page.on('pageerror', (error) => errors.push(error.stack || error.message));
    const api = await signIn(page);
    const albumTitle = 'Reactive "A&B" <Deluxe>';
    const comments = 'Liner notes: </textarea> & <bonus>';
    const response = await api.post('/api/lists', {
      data: {
        name: `Reactive ${id}`,
        data: [
          {
            artist: `Test ${id}`,
            album: albumTitle,
            comments,
            tracks: [
              { name: '1979', position: 1, length: 120000 },
              { name: '2 + 2 = 5', position: 2, length: 180000 },
            ],
          },
          { artist: `Test ${id}`, album: 'Another album' },
        ],
      },
    });
    expect(response.status()).toBe(201);
    const listId = (await response.json())._id;
    let otherPage;
    try {
      await page.reload();
      await page
        .getByRole('button', { name: new RegExp(`Reactive ${id}`) })
        .first()
        .click();
      const row = page.locator('.album-rows-container .album-row').first();
      await expect(row).toBeVisible();
      otherPage = await page.context().newPage();
      const remoteEvents = captureListEvents(otherPage);
      await otherPage.goto('/');
      await otherPage
        .getByRole('button', { name: new RegExp(`Reactive ${id}`) })
        .first()
        .click();
      const otherRow = otherPage
        .locator('.album-rows-container .album-row')
        .first();
      await expect(otherRow).toBeVisible();
      const pickRequest = page.waitForRequest(
        (request) =>
          request.url().includes('/api/track-picks/') &&
          request.method() === 'PUT'
      );
      await row.locator('.track-cell').click();
      await page
        .locator('#quickTrackMenu .track-option')
        .filter({ hasText: '1979' })
        .click();
      await expect(
        row.locator('[data-field="secondary-track-text"]')
      ).toContainText('1979');
      const originSocketId = (await pickRequest).headers()['x-socket-id'];
      expect(originSocketId).toBeTruthy();
      await expect(
        otherRow.locator('[data-field="secondary-track-text"]')
      ).toContainText('1979');
      await expect(otherPage.locator('#toast')).toHaveText(
        'List updated from another device'
      );
      await expect(page.locator('#toast')).not.toHaveText(
        'List updated from another device'
      );
      await page
        .locator('#quickTrackMenu .track-option')
        .filter({ hasText: '1979' })
        .click();
      await expect(
        row.locator('[data-field="primary-track-text"]')
      ).toContainText('1979');
      await page
        .locator('#quickTrackMenu')
        .getByRole('button', { name: 'Clear all picks' })
        .click();
      await expect(row.locator('[data-field="primary-track-text"]')).toHaveText(
        'Select Track'
      );
      await expect(
        row.locator('[data-field="secondary-track-text"]')
      ).toHaveCount(0);
      await expect(
        otherRow.locator('[data-field="primary-track-text"]')
      ).toHaveText('Select Track');
      await expect(page.locator('#toast')).not.toHaveText(
        'List updated from another device'
      );
      await page.locator('.album-name').first().click();
      for (const firstAlbum of ['Another album', albumTitle]) {
        const previousCount = remoteEvents.length;
        const reorderResponse = page.waitForResponse(
          (response) =>
            response.url().endsWith(`/api/lists/${listId}/reorder`) &&
            response.request().method() === 'POST'
        );
        const rows = page.locator('.album-rows-container .album-row');
        const target = await rows.last().boundingBox();
        await rows.first().dragTo(rows.last(), {
          sourcePosition: { x: 10, y: 10 },
          targetPosition: { x: 10, y: target.height - 5 },
        });
        const reordered = await reorderResponse;
        expect(reordered.ok()).toBe(true);
        expect(reordered.request().headers()['x-socket-id']).toBe(
          originSocketId
        );
        await expect(row.locator('.album-name')).toHaveText(firstAlbum);
        await expect(otherRow.locator('.album-name')).toHaveText(firstAlbum);
        expect(
          remoteEvents.slice(previousCount).map(({ event }) => event)
        ).toEqual(['list:updated']);
        expect(originEvents).toEqual([]);
        await expect(page.locator('#toast')).not.toHaveText(
          'List updated from another device'
        );
      }
      await otherPage.close();
      otherPage = null;
      await page.locator('.album-name').first().click();
      await row.locator('.album-name').click({ button: 'right' });
      await page.locator('#editAlbumOption').click();
      await expect(page.locator('#editAlbum')).toHaveValue(albumTitle);
      await expect(page.locator('#editComments')).toHaveValue(comments);
      await page.locator('#editComments').fill('My draft');
      const items = await (
        await page.request.get(`/api/lists/${listId}`)
      ).json();
      expect(
        (
          await api.put(`/api/track-picks/${items[0]._id}`, {
            data: { primary_track: '2 + 2 = 5', secondary_track: null },
          })
        ).ok()
      ).toBe(true);
      await expect(
        page.locator('.track-pick-item[data-track="2 + 2 = 5"]')
      ).toHaveAttribute('data-is-primary', 'true');
      expect(
        (
          await api.put(`/api/track-picks/${items[0]._id}`, {
            data: { primary_track: null, secondary_track: null },
          })
        ).ok()
      ).toBe(true);
      await expect(
        page.locator('.track-pick-item[data-track="2 + 2 = 5"]')
      ).toHaveAttribute('data-is-primary', 'false');
      await expect(page.locator('#editComments')).toHaveValue('My draft');
      await page.locator('#mobileEditSaveBtn').click();
      await expect(page.locator('#editComments')).toHaveCount(0);
      await expect(row.locator('.comment-text')).toHaveText('My draft');
      await expect(row.locator('[data-field="primary-track-text"]')).toHaveText(
        'Select Track'
      );
      // Exercise the actual 1024px boundary, not only narrow phone widths.
      await page.setViewportSize({ width: 1023, height: 844 });
      await expect(
        page.locator('.mobile-album-list .album-card').first()
      ).toBeVisible();
      await expect(
        page.locator('[data-track-play-btn="true"]:visible')
      ).toHaveCount(0);
      await page.screenshot({
        path: testInfo.outputPath('reactive-mobile.png'),
      });
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(row).toBeVisible();
      await row.locator('.comment-text').click();
      await row.locator('textarea').fill('Retryable inline draft');
      await page.route(
        '**/items/*/comment',
        (route) =>
          route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: '{"error":"Temporary failure"}',
          }),
        { times: 1 }
      );
      await row.locator('textarea').press('Enter');
      await expect(row.locator('textarea')).toHaveValue(
        'Retryable inline draft'
      );
      await expect(row.locator('textarea')).toBeEnabled();
      await row.locator('textarea').press('Enter');
      await expect(row.locator('.comment-text')).toHaveText(
        'Retryable inline draft'
      );
      await page.screenshot({
        path: testInfo.outputPath('reactive-desktop.png'),
      });
      expect(errors).toEqual([]);
    } finally {
      await otherPage?.close();
      await api.delete(`/api/lists/${listId}`);
    }
  });
});
