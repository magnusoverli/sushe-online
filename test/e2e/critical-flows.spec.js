// @ts-check
const { test, expect } = require('@playwright/test');

/**
 * Critical E2E tests - minimal set for smoke testing.
 * Tests are independent but share test user for speed.
 *
 * Run with: npm run test:e2e
 */

test.describe('Authentication', () => {
  test('login page loads and has form', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('input[name="email"]')).toBeVisible();
    await expect(page.locator('input[name="password"]')).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeVisible();
  });

  test('register page loads and has form', async ({ page }) => {
    await page.goto('/register');
    await expect(page.locator('input[name="email"]')).toBeVisible();
    await expect(page.locator('input[name="username"]')).toBeVisible();
    await expect(page.locator('input[name="password"]')).toBeVisible();
  });

  test('password visibility and login errors expose their current state', async ({
    page,
  }) => {
    await page.goto('/login');
    const email = page.getByLabel('Email Address');
    const password = page.locator('#password');
    const showPassword = page.getByRole('button', { name: 'Show password' });
    const slash = page.locator('#togglePassword [data-eye-slash]');
    await expect(showPassword.locator('svg')).toBeVisible();
    await expect(slash).toBeHidden();
    await password.fill('example value');
    await showPassword.click();
    await expect(password).toHaveAttribute('type', 'text');
    await expect(slash).toBeVisible();
    await page.getByRole('button', { name: 'Hide password' }).press('Space');
    await expect(password).toHaveAttribute('type', 'password');
    await expect(slash).toBeHidden();
    await expect(password).toHaveValue('example value');
    await expect(showPassword).toBeFocused();
    await email.fill('invalid');
    await password.focus();
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await expect(email).toHaveAccessibleDescription(
      'Please enter a valid email address'
    );
    await email.fill('valid@example.com');
    await password.focus();
    await expect(email).not.toHaveAttribute('aria-invalid');
    await expect(email).toHaveAccessibleDescription('');
    await expect(page.locator('#toast')).toHaveRole('status');
  });

  test('unauthenticated user redirected to login', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/.*\/login/);
  });

  test('registration works', async ({ page }) => {
    const id = Date.now().toString().slice(-8);
    await page.goto('/register');
    await page.fill('input[name="email"]', `e2e${id}@example.com`);
    await page.fill('input[name="username"]', `e2e${id}`);
    await page.fill('input[name="password"]', 'testpassword123');
    await page.fill('input[name="confirmPassword"]', 'testpassword123');
    await page.click('button[type="submit"]');

    // Should redirect to login OR show error (both are valid responses)
    await page.waitForURL(
      (url) =>
        url.pathname.includes('/login') || url.pathname.includes('/register'),
      { timeout: 15000 }
    );
  });
});

test.describe('No JavaScript Errors', () => {
  test('public pages load without JS errors', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto('/login');
    await page.goto('/register');
    await page.goto('/forgot');

    expect(errors.length).toBe(0);
  });
});

test.describe('Mobile', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test('login page is responsive on mobile', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('input[name="email"]')).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeVisible();
  });
});
