const { test, expect } = require('@playwright/test');
const { useTestAccount } = require('./test-account');

test.describe('Desktop album field editors', () => {
  const { id, signIn } = useTestAccount();
  const comments = 'Strong finish </textarea> & a great opener';

  async function readList(page, listId) {
    const current = await page.request.get(`/api/lists/${listId}`);
    expect(current.ok()).toBe(true);
    return {
      items: await current.json(),
      revision: current.headers()['x-list-revision'],
    };
  }

  async function openList(page, count = 1) {
    const api = await signIn(page);
    const result = await api.post('/api/lists', {
      data: {
        name: `Fields ${id}`,
        data: Array.from({ length: count }, (_, i) => ({
          artist: `Artist ${id}`,
          album: `Record <${i}>`,
          country: 'United Kingdom',
          genre_1: 'Progressive Metal',
          genre_2: 'Art Rock',
          comments,
          tracks: [{ name: 'First', length: 180000 }],
        })),
      },
    });
    expect(result.status()).toBe(201);
    const listId = (await result.json())._id;
    await page.reload();
    await page.locator(`#listNav [data-list-id="${listId}"]`).click();
    const row = page.locator('.album-rows-container .album-row').first();
    await expect(row.locator('.country-cell')).toHaveText('United Kingdom');
    return { row, editor: page.locator('#albumFieldEditor'), listId, api };
  }

  test('searches, chooses and clears metadata without resizing the row', async ({
    page,
  }) => {
    const { row, editor, listId } = await openList(page);
    const country = row.locator('.country-cell');
    const before = await row.boundingBox();
    await country.press('Enter');
    const search = editor.getByRole('combobox');
    await expect(search).toBeFocused();
    await expect(search).toHaveValue('');
    await expect(
      editor.getByRole('option', { selected: true })
    ).toBeInViewport();
    expect(await row.boundingBox()).toEqual(before);
    await search.fill('no such country');
    await expect(editor.getByText('No matches')).toBeVisible();
    await search.press('Enter');
    await search.fill('Norway');
    await search.press('Escape');
    await expect(country).toBeFocused();
    await expect(country).toHaveText('United Kingdom');
    await country.click();
    await search.fill('norw');
    await search.press('Enter');
    await expect(country).toHaveText('Norway');
    await row.locator('.genre-1-cell').click();
    await search.fill('gothic');
    await expect(editor.getByRole('option')).toHaveCount(3);
    await search.press('ArrowDown');
    await search.press('Enter');
    await expect(row.locator('.genre-1-cell')).toHaveText('Gothic Metal');
    await row.locator('.genre-2-cell').click();
    await editor.getByText('Clear selection').click();
    await expect(row.locator('.genre-2-cell')).toHaveText('Genre 2');
    const {
      items: [saved],
    } = await readList(page, listId);
    expect(saved.country).toBe('Norway');
    expect(saved.genre_1).toBe('Gothic Metal');
    expect(saved.genre_2).toBeFalsy();
  });

  test('comments support multiline drafts, cancel, save, and click-away into another editor', async ({
    page,
  }) => {
    const { row, editor } = await openList(page);
    const comment = row.locator('.comment-cell');
    const other = row.locator('.comment-2-cell');
    const text = editor.locator('textarea');
    await comment.click();
    await expect(text).toHaveValue(comments);
    expect(await text.evaluate((el) => el.selectionStart)).toBe(
      comments.length
    );
    await text.fill('Discard me');
    await editor.getByText('Cancel').click();
    await expect(comment).toHaveText(comments);
    await comment.click();
    await text.fill('First');
    await text.press('Shift+Enter');
    await text.pressSequentially('Second');
    await editor.getByText('Save', { exact: true }).click();
    await expect(comment).toHaveText('First Second');
    await other.click();
    await text.fill('Additional notes');
    await row.locator('.country-cell').click();
    await expect(editor.getByRole('combobox')).toBeFocused();
    await expect(other).toHaveText('Additional notes');
    await row.locator('.track-cell').click();
    await expect(editor).toHaveCount(0);
    await expect(page.locator('#trackPicker')).toBeVisible();
  });

  test('emoji suggestions own Escape, Enter and pointer selection', async ({
    page,
  }) => {
    const { row, editor } = await openList(page);
    await row.locator('.comment-cell').click();
    const text = editor.locator('textarea');
    const option = page.locator('.emoji-autocomplete-option').first();
    await text.fill(':heart');
    await expect(option).toBeVisible();
    await text.press('Escape');
    await expect(option).toBeHidden();
    await expect(text).toBeFocused();
    await text.fill(':smile');
    await expect(option).toBeVisible();
    await text.press('Enter');
    await expect(text).not.toHaveValue(':smile');
    await text.fill(':heart');
    await option.click();
    await expect(text).not.toHaveValue(':heart');
    await text.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(row.locator('.comment-cell')).toHaveText(comments);
  });

  test('reopens a failed click-away save for retry', async ({ page }) => {
    const { row, editor } = await openList(page);
    await page.route(
      '**/items/*/comment',
      (route) => route.fulfill({ status: 400, json: { error: 'Rejected' } }),
      { times: 1 }
    );
    await row.locator('.comment-cell').click();
    const text = editor.locator('textarea');
    await text.fill('Retry this');
    await row.locator('.album-name').click();
    await expect(editor).toHaveCount(0);
    await expect(page.locator('#toast')).toContainText('Comment not saved');
    await row.locator('.comment-cell').click();
    await expect(text).toHaveValue('Retry this');
    await text.press('Enter');
    await expect(editor).toHaveCount(0);
    await expect(row.locator('.comment-cell')).toHaveText('Retry this');
  });

  test('live changes update the cell without silently replacing or saving the draft', async ({
    page,
  }) => {
    const { row, editor, api, listId } = await openList(page);
    const {
      items: [item],
    } = await readList(page, listId);
    const cell = row.locator('.comment-cell');
    await cell.click();
    const text = editor.locator('textarea');
    await text.fill('Local notes');
    const changed = await api.patch(
      `/api/lists/${listId}/items/${encodeURIComponent(item.album_id)}/comment`,
      { data: { comment: 'Remote notes' } }
    );
    expect(changed.ok()).toBe(true);
    await expect(cell).toHaveText('Remote notes');
    await expect(text).toHaveValue('Local notes');
    await text.press('Enter');
    await expect(page.locator('#toast')).toContainText('changed elsewhere');
    await text.press('Escape');
    await cell.click();
    await expect(text).toHaveValue('Remote notes');
  });

  test('refreshes the checked choice during search and saves against the live value', async ({
    page,
  }) => {
    const { row, editor, api, listId } = await openList(page);
    const {
      items: [item],
    } = await readList(page, listId);
    const country = row.locator('.country-cell');
    await country.click();
    const search = editor.getByRole('combobox');
    await search.fill('united');
    const response = await api.patch(
      `/api/albums/${encodeURIComponent(item.album_id)}/country`,
      { data: { country: 'United States' } }
    );
    expect(response.ok()).toBe(true);
    await expect(country).toHaveText('United States');
    await expect(editor.getByRole('option', { selected: true })).toContainText(
      'United States'
    );
    await expect(search).toHaveValue('united');
    await editor.getByRole('option', { name: 'United Kingdom' }).click();
    await expect(country).toHaveText('United Kingdom');
  });

  test('a draft follows its album after another device reorders the list', async ({
    page,
  }) => {
    const { row, editor, api, listId } = await openList(page, 2);
    const { items, revision } = await readList(page, listId);
    await row.locator('.comment-cell').click();
    const text = editor.locator('textarea');
    await text.fill('Only on record zero');
    const response = await api.post(`/api/lists/${listId}/reorder`, {
      headers: { 'If-Match': `"${revision}"` },
      data: { order: items.map((item) => item.album_id).reverse() },
    });
    expect(response.ok()).toBe(true);
    await expect(row.locator('.album-name')).toHaveText('Record <1>');
    await expect(editor).toHaveCount(0);
    const moved = page.locator('.album-row').last().locator('.comment-cell');
    await moved.click();
    await expect(text).toHaveValue('Only on record zero');
    await text.press('Enter');
    await expect(moved).toHaveText('Only on record zero');
    await expect(row.locator('.comment-cell')).toHaveText(comments);
  });

  test('keeps the panel anchored on short screens and suspends drafts when switching to mobile', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1100, height: 640 });
    const { editor } = await openList(page, 12);
    const row = page.locator('.album-rows-container .album-row').nth(2);
    const genre = row.locator('.genre-2-cell');
    await genre.click();
    await expect(editor).toBeInViewport({ ratio: 1 });
    const gapAbove = async () => {
      const panel = await editor.boundingBox();
      const cell = await genre.boundingBox();
      return Math.round(cell.y - panel.y - panel.height);
    };
    await expect.poll(gapAbove).toBe(4);
    const search = editor.getByRole('combobox');
    const position = await search.boundingBox();
    await search.fill('art rock');
    expect(await search.boundingBox()).toEqual(position);
    const initialTop = (await genre.boundingBox()).y;
    await page.locator('#albumContainer').evaluate((el) => {
      el.scrollTop += 40;
    });
    await expect
      .poll(async () => (await genre.boundingBox()).y)
      .toBeLessThan(initialTop);
    await expect.poll(gapAbove).toBe(4);
    await page.keyboard.press('Escape');
    await row.locator('.comment-2-cell').click();
    await editor.locator('textarea').fill('Keep me');
    await expect(editor).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(editor).toHaveCount(0);
    await page.setViewportSize({ width: 1200, height: 800 });
    await row.locator('.comment-2-cell').click();
    await expect(editor.locator('textarea')).toHaveValue('Keep me');
    await editor.getByRole('button', { name: 'Close' }).click();
    await row.locator('.comment-2-cell').click();
    await expect(editor.locator('textarea')).toHaveValue('');
  });

  test('Classic keeps its in-cell country, genre and comment inputs', async ({
    page,
  }) => {
    const { api, listId, row, editor } = await openList(page);
    const response = await api.post('/settings/update-ui-variant', {
      data: { uiVariant: 'classic' },
    });
    expect(response.ok()).toBe(true);
    await page.reload();
    await page.locator(`#listNav [data-list-id="${listId}"]`).click();
    await row.locator('.country-cell').click();
    await row.locator('input[list]').fill('Sweden');
    await page.keyboard.press('Enter');
    await expect(row.locator('.country-cell')).toHaveText('Sweden');
    await row.locator('.genre-1-cell').click();
    await page.locator('.genre-edit-dropdown [data-value="Art Rock"]').click();
    await expect(row.locator('.genre-1-cell')).toHaveText('Art Rock');
    await row.locator('.comment-cell').click();
    await row.locator('textarea').fill('Classic notes');
    await page.keyboard.press('Enter');
    await expect(row.locator('.comment-cell')).toHaveText('Classic notes');
    await expect(editor).toHaveCount(0);
  });
});
