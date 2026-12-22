const { test, expect } = require('@playwright/test');
const { useAudioUpload, audioZip, silence } = require('./my-audio-fixture');
const openUpload = useAudioUpload();

test('the shared footer controls local tracks without a close button', async ({
  page,
}) => {
  const { row, modal } = await openUpload(page);
  const long = silence(20);
  await modal
    .locator('input[type=file]')
    .setInputFiles(audioZip({ '01 First.wav': long, '02 Last.wav': long }));
  await modal.getByText('Confirm and convert').click();
  await modal.locator('[data-play]').click();
  const footer = page.locator('#spotifyMiniplayer');
  const audio = footer.locator('audio');
  await expect(footer).toHaveAttribute('data-playing', 'true');
  await expect(footer.getByText('My Audio', { exact: true })).toHaveCount(0);
  await expect(
    footer.getByRole('button', { name: 'Close player', includeHidden: true })
  ).toHaveCount(0);
  await expect(row).toHaveClass(/album-row--now-playing/);
  await page.locator('#miniplayerPlayPause').click();
  await expect(audio).toHaveJSProperty('paused', true);
  await page.locator('#miniplayerMute').click();
  await expect(audio).toHaveJSProperty('volume', 0);
  await page.locator('#miniplayerProgress').press('Home');
  await page.locator('#miniplayerProgress').press('End');
  await expect
    .poll(() => audio.evaluate((el) => el.currentTime))
    .toBeGreaterThan(9);
  await page.locator('#miniplayerNext').click();
  await expect(page.locator('#miniplayerTrack')).toHaveText('Last');
  await expect(page.locator('#miniplayerNext')).toBeDisabled();
  await page.locator('#miniplayerPrev').click();
  await expect(page.locator('#miniplayerTrack')).toHaveText('First');
  await page.setViewportSize({ width: 375, height: 768 });
  await expect(page.locator('.mobile-album-list .album-card')).toHaveClass(
    /album-row--now-playing/
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await row.locator('[data-my-audio]').click();
  await expect(footer.locator('audio')).toHaveCount(1);
  await expect(row).toHaveClass(/album-row--now-playing/);
});

test('Spotify controls and polling hand off to local playback and back', async ({
  page,
}) => {
  const mutations = [];
  await page.addInitScript(() => {
    document.addEventListener('readystatechange', () => {
      const data = document.getElementById('page-data');
      if (!data || document.readyState !== 'interactive') return;
      const state = JSON.parse(data.textContent);
      if (!state.currentUser) return;
      Object.assign(state.currentUser, {
        spotifyAuth: true,
        musicService: 'spotify',
      });
      data.textContent = JSON.stringify(state);
    });
  });
  await page.route('**/api/spotify/*', (route) => {
    const req = route.request();
    if (req.method() !== 'GET') mutations.push(req.url());
    const path = new URL(req.url()).pathname;
    if (path === '/api/spotify/devices')
      return route.fulfill({
        json: {
          devices: [{ id: 'kitchen', name: 'Kitchen', type: 'Speaker' }],
        },
      });
    if (path === '/api/spotify/album')
      return route.fulfill({ json: { id: 'remote-album' } });
    const data =
      path === '/api/spotify/playback'
        ? {
            is_playing: false,
            device: { name: 'Kitchen', volume_percent: 30 },
            progress_ms: 0,
            item: {
              id: 'remote',
              name: 'Spotify track',
              duration_ms: 180000,
              artists: [{ name: 'Remote artist' }],
              album: { name: 'Remote album' },
            },
          }
        : { success: true };
    return route.fulfill({ json: data });
  });
  const { modal, row } = await openUpload(page);
  const title = page.locator('#miniplayerTrack');
  await expect(title).toHaveText('Spotify track');
  await modal
    .locator('input[type=file]')
    .setInputFiles(audioZip({ '01 Local.wav': silence(20) }));
  await modal.getByText('Confirm and convert').click();
  await modal.locator('[data-play]').click();
  await expect(title).toHaveText('Local');
  await page.locator('#miniplayerPlayPause').click();
  await page.locator('#miniplayerMute').click();
  await expect(page.locator('#miniplayerDeviceBtn')).toBeHidden();
  await expect(row).toHaveClass(/album-row--now-playing/);
  expect(mutations).toEqual([]);
  await row.click({ button: 'right' });
  await page.locator('#playAlbumOption').hover();
  await page.locator('#playAlbumSubmenu [data-device-id="kitchen"]').click();
  await expect(page.locator('#spotifyMiniplayer audio')).toHaveCount(0);
  await expect(row).not.toHaveClass(/album-row--now-playing/);
  await expect(title).toHaveText('Spotify track');
  await expect(page.locator('#miniplayerDeviceBtn')).toBeVisible();
  await expect(page.locator('#miniplayerVolume')).toHaveValue('30');
  await page.locator('#miniplayerPlayPause').click();
  await expect.poll(() => mutations.length).toBe(2);
  expect(mutations[0]).toMatch(/\/spotify\/play$/);
  expect(mutations[1]).toMatch(/\/spotify\/resume$/);
});
