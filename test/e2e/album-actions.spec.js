const { test, expect } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const { sessionApi } = require('./session-api');

test.describe('Album and sidebar actions', () => {
  test.skip(!process.env.DATABASE_URL, 'Requires the local test database');
  const id = randomUUID();
  const email = `actions-${id}@example.com`;
  const password = 'TestActions123!';
  let pool;

  test.beforeAll(async () => {
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await pool.query(
      `INSERT INTO users (_id, email, username, hash, role, approval_status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, 'admin', 'approved', NOW(), NOW())`,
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
    await page.reload();
    const nav = page.locator('#listNav');
    const group = nav.locator(`[data-group-id="${groupId}"]`);
    const header = group.locator('.group-header-btn');
    const otherHeader = nav.locator(
      `[data-group-id="${secondGroup}"] .group-header-btn`
    );
    const dragAndSave = async (from, to, url) => {
      const saved = page.waitForResponse(
        (r) => r.url().endsWith(url) && r.request().method() === 'POST'
      );
      const box = await to.boundingBox();
      await from.dragTo(to, { targetPosition: { x: 10, y: box.height - 2 } });
      expect((await saved).ok()).toBe(true);
      await page.reload();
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
