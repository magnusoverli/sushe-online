const { test, expect } = require('@playwright/test');
const { useTestAccount } = require('./test-account');

async function mockSearch(page, artist) {
  const release = (id, type) => ({
    id,
    title: `Record ${id}`,
    'primary-type': type,
    'first-release-date': '2011-02-01',
    'artist-credit': [{ name: artist, artist: { id: 'singer', name: artist } }],
  });
  const groups = [
    release('a', 'Album'),
    release('b', 'EP'),
    release('c', 'EP'),
  ];
  await page.route('**/api/proxy/musicbrainz?*', (route) => {
    const endpoint = new URL(route.request().url()).searchParams.get(
      'endpoint'
    );
    if (endpoint.startsWith('artist/?')) {
      return route.fulfill({
        json: { artists: [{ id: 'singer', name: artist }] },
      });
    }
    const offset = new URL(endpoint, 'http://localhost').searchParams.get(
      'offset'
    );
    const results =
      offset === null ? groups : groups.slice(+offset, +offset + 2);
    return route.fulfill({
      json: { 'release-groups': results, count: groups.length },
    });
  });
  await page.route('**/api/artist-image?*', (route) =>
    route.fulfill({ json: { url: null } })
  );
  await page.route('**/api/proxy/itunes?*', (route) =>
    route.fulfill({ json: { results: [] } })
  );
}

async function dropCover(page, type) {
  await page.locator('#coverPreview').evaluate((zone, mime) => {
    const dataTransfer = new globalThis.DataTransfer();
    const png = document.createElement('canvas').toDataURL().split(',')[1];
    const bytes = Uint8Array.from(globalThis.atob(png), (c) => c.charCodeAt(0));
    const file = new File(
      [bytes],
      mime === 'image/png' ? 'cover.png' : 'other.txt',
      { type: mime }
    );
    dataTransfer.items.add(file);
    zone.dispatchEvent(
      new globalThis.DragEvent('drop', {
        dataTransfer,
        bubbles: true,
        cancelable: true,
      })
    );
  }, type);
}

test.describe('Add album', () => {
  const { id, signIn } = useTestAccount();
  const artist = `Artist ${id}`;

  async function openModal(page) {
    const api = await signIn(page);
    const response = await api.post('/api/lists', {
      data: { name: 'New releases', data: [{ artist, album: 'Record a' }] },
    });
    expect(response.status()).toBe(201);
    const listId = (await response.json())._id;
    await page.reload();
    await page.locator(`#listNav [data-list-id="${listId}"]`).click();
    await expect(page.locator('.album-rows-container .album-row')).toHaveCount(
      1
    );
    await page
      .locator('#addAlbumFAB:visible, [data-g-add-album]:visible')
      .first()
      .click();
    await expect(page.locator('#artistSearchInput')).toBeFocused();
    return { api, listId };
  }

  test('keeps the active filter and keyboard position through paging and back navigation', async ({
    page,
  }) => {
    await mockSearch(page, artist);
    await openModal(page);
    await page.setViewportSize({ width: 390, height: 800 });
    const back = page.locator('#addAlbumHeaderBack');
    await expect(back).toHaveAccessibleName('Close Add Album');
    const search = page.locator('#artistSearchInput');
    await search.fill(artist);
    await search.press('Enter');
    const singer = page.locator('#artistList .add-album-row');
    await singer.press('Enter');
    await expect(page.locator('#backToArtists')).toBeFocused();
    await expect(back).toHaveAccessibleName('Back to artists');
    const ep = page.locator('button[data-filter="EP"]');
    await ep.press('Space');
    await expect(ep).toBeFocused();
    await page.locator('.add-album-more').press('Enter');
    await expect(page.locator('[data-album-id="c"]')).toBeFocused();
    await expect(ep).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#albumList .add-album-row:visible')).toHaveCount(
      2
    );
    await back.click();
    await expect(singer).toBeFocused();
    await singer.press('Enter');
    await expect(page.locator('button[data-filter="all"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await back.click();
    await page.locator('#manualEntryBtn').press('Enter');
    await expect(page.locator('#manualArtist')).toBeFocused();
    await expect(back).toHaveAccessibleName('Back to search');
    await back.click();
    await expect(search).toBeFocused();
    await expect(back).toHaveAccessibleName('Close Add Album');
    await back.click();
    await expect(page.locator('#addAlbumModal')).toBeHidden();
  });

  test('updates existing search results when list membership changes remotely', async ({
    page,
  }) => {
    await mockSearch(page, artist);
    const { api, listId } = await openModal(page);
    await page.locator('button[data-mode="album"]').click();
    await page.locator('#artistSearchInput').fill('Record');
    await page.locator('#searchArtistBtn').click();
    const first = page.locator('[data-album-id="a"]');
    const second = page.locator('[data-album-id="b"]');
    await expect(first).toBeDisabled();
    await expect(second).toBeEnabled();
    const change = await api.put(`/api/lists/${listId}`, {
      data: { data: [{ artist, album: 'Record b' }] },
    });
    expect(change.ok()).toBe(true);
    await expect(first).toBeEnabled();
    await expect(first).toHaveAccessibleName(/^Add Record a/);
    await expect(first).toHaveJSProperty('tabIndex', 0);
    await expect(second).toBeDisabled();
    await expect(second).toHaveJSProperty('tabIndex', -1);
    await expect(second).toContainText('In list');
    await expect(second).toHaveAccessibleName(/Already in this list/);
  });

  test('requires a calendar date and preserves the accepted cover after invalid replacements', async ({
    page,
  }) => {
    await openModal(page);
    await page.locator('#manualEntryBtn').click();
    await page.fill('#manualArtist', `Manual ${id}`);
    await page.fill('#manualAlbum', 'Leap Day');
    const submit = page.locator('button[form="manualAlbumForm"]');
    const date = page.locator('#manualReleaseDate');
    await submit.click();
    await expect(date).toBeFocused();
    await date.press('1');
    await submit.click();
    await expect(date).toBeFocused();
    await date.fill('2024-02-29');
    await dropCover(page, 'image/png');
    const preview = page.locator('#coverPreview img');
    await expect(preview).toBeVisible();
    const accepted = await preview.getAttribute('src');
    await dropCover(page, 'text/plain');
    const input = page.locator('#manualCoverArt');
    await expect(input).toHaveValue(/cover\.png$/);
    await input.setInputFiles({
      name: 'broken.png',
      mimeType: 'image/png',
      buffer: Buffer.from('broken'),
    });
    await expect(page.locator('#manualAlbumForm:valid')).toHaveCount(1);
    await expect(input).toHaveValue(/cover\.png$/);
    await expect(preview).toHaveAttribute('src', accepted);
    const save = page.waitForResponse(
      (response) =>
        response.url().includes('/api/lists/') &&
        ['PATCH', 'PUT'].includes(response.request().method())
    );
    await submit.click();
    const response = await save;
    expect(response.ok()).toBe(true);
    const body = response.request().postDataJSON();
    const saved = (body.added || body.data).find(
      (album) => album.album === 'Leap Day'
    );
    expect(saved.release_date).toBe('2024-02-29');
    expect(saved.cover_image).toBeTruthy();
  });
});
