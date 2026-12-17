const { test, expect } = require('@playwright/test');
const { useTestAccount } = require('./test-account');

test.describe('Main list menu', () => {
  const { signIn } = useTestAccount();

  test('replaces an unlocked main list and respects a new lock on desktop and mobile', async ({
    page,
  }) => {
    const api = await signIn(page);
    const year = 2026;
    const create = async (name) => {
      const response = await api.post('/api/lists', { data: { name, year } });
      expect(response.status()).toBe(201);
      return (await response.json())._id;
    };
    const first = await create('First');
    const second = await create('Second');
    const initial = await api.post(`/api/lists/${first}/main`, {
      data: { isMain: true },
    });
    expect(initial.ok()).toBe(true);

    // Simulate a lock change without locking the shared test database.
    let locked = false;
    await page.route('**/api/locked-years', (route) =>
      route.fulfill({ json: { years: locked ? [year] : [] } })
    );
    await page.reload();
    const openMenu = (id) =>
      page
        .locator(`#listNav [data-list-id="${id}"]`)
        .click({ button: 'right' });
    const toggle = page.locator('#toggleMainOption');
    await openMenu(second);
    await toggle.click();
    await expect(page.locator('#toast')).toContainText('replaced "First"');
    const lists = await (await page.request.get('/api/lists')).json();
    expect(lists[first].isMain).toBe(false);
    expect(lists[second].isMain).toBe(true);

    await openMenu(first);
    await expect(toggle).toBeEnabled();
    locked = true;
    const error = `Cannot change main status: Year ${year} is locked`;
    await page.route(`**/api/lists/${first}/main`, (route) =>
      route.fulfill({ status: 403, json: { error, year, yearLocked: true } })
    );
    await toggle.click();
    await expect(page.locator('#toast')).toHaveText(error);
    await openMenu(first);
    await expect(toggle).toContainText('year locked');
    await expect(toggle).toBeDisabled();
    await page.locator('#albumContainer').click();
    await openMenu(second);
    await expect(toggle).toContainText('Remove Main Status (year locked)');
    await expect(toggle).toBeDisabled();

    await page.locator('#albumContainer').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page
      .locator(`#mobileListNav [data-list-menu-btn="${first}"]`)
      .click();
    const mobileToggle = page.locator('[data-action="toggle-main"]');
    await expect(mobileToggle).toContainText('Set as Main (year locked)');
    await expect(mobileToggle).toBeDisabled();
  });
});
