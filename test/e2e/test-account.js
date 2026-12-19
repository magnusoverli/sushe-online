const { test, expect } = require('@playwright/test');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const { randomUUID } = require('node:crypto');
const { sessionApi } = require('./session-api');

function useTestAccount({ role = 'user' } = {}) {
  test.skip(!process.env.DATABASE_URL, 'Requires the local test database');
  let pool;
  const id = randomUUID();
  const email = `reactive-${id}@example.com`;
  const password = 'ReactiveTest123!';

  test.beforeEach(async () => {
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await pool.query(
      `INSERT INTO users (_id, email, username, hash, role, approval_status, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, 'approved', NOW(), NOW())`,
      [
        id,
        email,
        `reactive-${id.slice(0, 8)}`,
        await bcrypt.hash(password, 12),
        role,
      ]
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
    // The server-rendered header is visible before the app module wires its
    // buttons. Wait for deferred scripts before returning control to the test.
    await page.waitForLoadState('domcontentloaded');
    return sessionApi(page);
  }

  return { id, signIn };
}

// Cached sidebar buttons can appear before menus are wired. The initial
// socket sync then replaces those buttons and their drag targets.
async function reloadWithSidebar(page) {
  await page.reload({ waitUntil: 'commit' });
  await Promise.all([
    page.waitForResponse('**/api/lists'),
    page.waitForResponse('**/api/groups'),
  ]);
}

module.exports = { useTestAccount, reloadWithSidebar };
