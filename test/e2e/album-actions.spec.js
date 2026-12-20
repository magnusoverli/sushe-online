const { test, expect } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const { sessionApi } = require('./session-api');
const { reloadWithSidebar } = require('./test-account');

test.describe('Album and sidebar actions', () => {
  test.skip(!process.env.DATABASE_URL, 'Requires the local test database');
  const id = randomUUID();
  const email = `actions-${id}@example.com`;
  const password = 'TestActions123!';
  let pool;

  test.beforeAll(async () => {
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await pool.query(
      `INSERT INTO users (_id, email, username, hash, role, approval_status, created_at, updated_at, ui_variant)
       VALUES ($1, $2, $3, $4, 'admin', 'approved', NOW(), NOW(), 'classic')`,
      [id, email, `actions-${id.slice(0, 8)}`, await bcrypt.hash(password, 10)]
    );
  });

  test.afterAll(async () => {
    if (!pool) return;
    await pool.query('DELETE FROM users WHERE _id = $1', [id]);
    await pool.end();
  });

  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(password);
    await page.locator('#loginButton').click();
    await expect(page).toHaveURL(/\/$/);
  });

  test('a former Classic admin gets the Gothic editor and album menu', async ({
    page,
  }) => {
    const api = sessionApi(page);
    const created = await api.post('/api/lists', {
      data: {
        name: 'Former Classic account',
        data: [
          { artist: 'Artist', album: 'Record', comments: 'Existing notes' },
        ],
      },
    });
    expect(created.status()).toBe(201);
    const listId = (await created.json())._id;
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-ui', 'gothic');
    await page.locator(`#listNav [data-list-id="${listId}"]`).click();
    const row = page.locator('.album-rows-container .album-row').first();
    await row.locator('.comment-cell').click();
    await expect(page.locator('#albumFieldEditor textarea')).toHaveValue(
      'Existing notes'
    );
    await page.keyboard.press('Escape');
    await row.click({ button: 'right' });
    await expect(page.locator('#reidentifyAlbumOption')).toBeVisible();
    await expect(page.locator('#regenerateSummaryOption')).toHaveCount(0);
  });

  test('Edit details sends the original cover and loads full artwork on dense displays', async ({
    page,
  }) => {
    await page.addInitScript(() =>
      Object.defineProperty(window, 'devicePixelRatio', { value: 2 })
    );
    const created = await sessionApi(page).post('/api/lists', {
      data: {
        name: 'Cover quality',
        data: [{ artist: 'Cover artist', album: randomUUID() }],
      },
    });
    expect(created.status()).toBe(201);
    const listId = (await created.json())._id;
    const openList = async () => {
      await page.reload();
      await page.locator(`#listNav [data-list-id="${listId}"]`).click();
    };
    await openList();
    const row = page.locator('.album-rows-container .album-row').first();
    await row.click({ button: 'right' });
    await page.locator('#editAlbumOption').click();
    const buffer = await require('sharp')({
      create: { width: 1024, height: 1024, channels: 3, background: 'blue' },
    })
      .png()
      .toBuffer();
    await page
      .locator('#editCoverArt')
      .setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer });
    await expect(page.locator('#editCoverBtn')).toContainText('Cover selected');
    const saved = page.waitForResponse(
      (res) =>
        res.request().method() === 'PATCH' && res.url().endsWith('/cover')
    );
    await page.locator('#mobileEditSaveBtn').click();
    const response = await saved;
    expect(response.ok()).toBeTruthy();
    expect(response.request().postDataJSON().cover_image).toBe(
      buffer.toString('base64')
    );
    const cover = row.locator('[data-cover-media] img');
    const verify = async () =>
      expect.poll(() => cover.evaluate((img) => img.naturalWidth)).toBe(512);
    await verify();
    await openList();
    await verify();
  });

  test('release metadata stays literal and failed cover art keeps its placeholder', async ({
    page,
  }) => {
    const api = sessionApi(page);
    const created = await api.post('/api/lists', {
      data: {
        name: 'Release test',
        data: [{ artist: 'Artist', album: 'Test release' }],
      },
    });
    expect(created.status()).toBe(201);
    const title = 'Live <Deluxe> & "Extras"';
    const candidate = {
      id: 'A"B',
      title,
      artist: 'A & B',
      type: 'Album',
      isCurrent: true,
      coverUrl: '/missing-test-cover',
    };
    await page.route('**/missing-test-cover', (route) =>
      route.fulfill({ status: 404, body: '' })
    );
    await page.route('**/api/admin/album/reidentify/search', (route) =>
      route.fulfill({ json: { candidates: [candidate] } })
    );
    await page.reload();
    await page
      .getByRole('button', { name: /Release test/ })
      .first()
      .click();
    await page.locator('.album-row').first().click({ button: 'right' });
    await page.locator('#reidentifyAlbumOption').click();
    const label = page.locator('.release-candidate');
    await expect(label).toContainText(title);
    await expect(label.locator('input')).toHaveValue(candidate.id);
    await expect(label.locator('input')).toBeChecked();
    await expect(label.locator('.fa-compact-disc')).toBeVisible();
    await expect(page.locator('#releaseSelectionConfirmBtn')).toBeEnabled();
  });

  test('selected albums can be moved and removed together', async ({
    page,
  }) => {
    const api = sessionApi(page);
    const create = async (data) => {
      const response = await api.post('/api/lists', { data });
      expect(response.status()).toBe(201);
      return (await response.json())._id;
    };
    const titles = ['One', 'Two', 'Three', 'Four'];
    const sourceId = await create({
      name: 'Selection source',
      data: titles.map((album) => ({ artist: 'Selection artist', album })),
    });
    const targetId = await create({
      name: 'Selection target',
      year: 2019,
      data: [],
    });
    // A year without a main list would open the list setup wizard over the page.
    expect((await api.post('/api/lists/setup-dismiss')).ok()).toBe(true);
    await page.reload();
    await page
      .getByRole('button', { name: /Selection source/ })
      .first()
      .click();

    const rows = page.locator(
      '#albumContainer .album-rows-container > .album-row'
    );
    const selectedRows = page.locator(
      '#albumContainer .album-row.album-row--selected'
    );
    const albumName = (index) => rows.nth(index).locator('.album-name');
    await expect(rows).toHaveCount(4);

    // Clicking the only selected row again deselects it.
    await albumName(0).click();
    await expect(selectedRows).toHaveCount(1);
    await albumName(0).click();
    await expect(selectedRows).toHaveCount(0);

    // Clicking the sidebar or the top header deselects everything.
    for (const area of ['#sidebar', '.app-layout > header']) {
      await albumName(0).click();
      await albumName(1).click({ modifiers: ['ControlOrMeta'] });
      await expect(selectedRows).toHaveCount(2);
      await page.locator(area).dispatchEvent('click');
      await expect(selectedRows).toHaveCount(0);
    }

    // Click selects, Shift+click extends to a range, Ctrl/Cmd+click toggles.
    await albumName(0).click();
    await expect(selectedRows).toHaveCount(1);
    await albumName(2).click({ modifiers: ['Shift'] });
    await expect(selectedRows).toHaveCount(3);
    await albumName(1).click({ modifiers: ['ControlOrMeta'] });
    await expect(selectedRows).toHaveCount(2);

    await albumName(2).click({ button: 'right' });
    await expect(page.locator('#albumContextMenuHeader')).toHaveText(
      '2 albums selected'
    );
    await expect(page.locator('#editAlbumOption')).toBeHidden();
    await page.locator('#moveAlbumOption').hover();
    await page.locator('#albumMoveSubmenu [data-year="2019"]').hover();
    await page
      .locator('#albumMoveListsSubmenu [data-target-list]')
      .filter({ hasText: 'Selection target' })
      .click();
    await expect(page.locator('#confirmationMessage')).toHaveText(
      'Move 2 albums to "Selection target (2019)"?'
    );
    const requests = [];
    page.on('request', (req) => {
      const path = new URL(req.url()).pathname;
      if (
        [`/api/lists/${targetId}`, `/api/lists/${sourceId}/transfer`].includes(
          path
        )
      )
        requests.push([req.method(), path]);
    });
    const sourceCount = page.locator(
      `#listNav [data-list-id="${sourceId}"] .sidebar-count`
    );
    await expect(sourceCount).toHaveText('4');
    await page.locator('#confirmationConfirmBtn').click();

    await expect(rows).toHaveCount(2);
    expect(requests).toEqual([['POST', `/api/lists/${sourceId}/transfer`]]);
    // The server skips this tab's own realtime echo, so the move must update
    // the sidebar count itself.
    await expect(sourceCount).toHaveText('2');
    await expect(selectedRows).toHaveCount(0);
    await expect(rows.locator('.album-name')).toHaveText(['Two', 'Four']);
    const target = await (
      await page.request.get(`/api/lists/${targetId}`)
    ).json();
    const targetItems = Array.isArray(target) ? target : target.items;
    expect(targetItems.map((item) => item.album).sort()).toEqual([
      'One',
      'Three',
    ]);

    await albumName(0).click();
    await albumName(1).click({ modifiers: ['Shift'] });
    await albumName(0).click({ button: 'right' });
    await page.locator('#removeAlbumOption').click();
    await expect(page.locator('#confirmationMessage')).toHaveText(
      'Remove 2 albums?'
    );
    await page.locator('#confirmationConfirmBtn').click();
    await expect(page.getByText('This list is empty')).toBeVisible();
  });

  test('sidebar collection and list drags persist after reload', async ({
    page,
  }) => {
    const api = sessionApi(page);
    const create = async (url, data) => {
      const response = await api.post(url, { data });
      expect(response.status()).toBe(201);
      return (await response.json())._id;
    };
    const groupId = await create('/api/groups', { name: 'Collection A' });
    const secondGroup = await create('/api/groups', { name: 'Collection B' });
    await create('/api/lists', { name: 'First list', groupId });
    await create('/api/lists', { name: 'Second list', groupId });
    await reloadWithSidebar(page);
    const nav = page.locator('#listNav');
    const group = nav.locator(`[data-group-id="${groupId}"]`);
    const header = group.locator('.group-header-btn');
    const otherHeader = nav.locator(
      `[data-group-id="${secondGroup}"] .group-header-btn`
    );
    const dragAndSave = async (from, to, url) => {
      await expect(to).toBeVisible();
      const box = await to.boundingBox();
      const saved = page.waitForResponse(
        (r) => r.url().endsWith(url) && r.request().method() === 'POST'
      );
      await from.dragTo(to, { targetPosition: { x: 10, y: box.height - 2 } });
      expect((await saved).ok()).toBe(true);
      await reloadWithSidebar(page);
    };
    await expect(header).toBeVisible();
    if ((await header.getAttribute('aria-expanded')) === 'true')
      await header.click();
    await dragAndSave(header, otherHeader, '/api/groups/reorder');
    await expect(
      nav.locator(
        `[data-group-id="${secondGroup}"] ~ [data-group-id="${groupId}"]`
      )
    ).toHaveCount(1);
    if ((await header.getAttribute('aria-expanded')) !== 'true')
      await header.click();
    const lists = group.locator('.sidebar-list-btn');
    const previousLast = await lists.last().textContent();
    await dragAndSave(lists.first(), lists.last(), '/api/lists/reorder');
    await expect(lists.first()).toHaveText(previousLast.trim());
  });
});
