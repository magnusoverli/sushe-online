const { test, expect } = require('@playwright/test');
const { useAudioUpload, audioZip, silence } = require('./my-audio-fixture');
const openUpload = useAudioUpload();

async function playAlbum(page) {
  const { row, modal } = await openUpload(page);
  const long = silence(20);
  await modal
    .locator('input[type=file]')
    .setInputFiles(audioZip({ '01 First.wav': long, '02 Last.wav': long }));
  await modal.getByText('Confirm and convert').click();
  await modal.locator('[data-play]').click();
  return row;
}

test('the shared footer controls local tracks without a close button', async ({
  page,
}) => {
  const row = await playAlbum(page);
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
  const device = page.locator('#miniplayerDeviceBtn');
  await device.click();
  const menu = page.locator('#miniplayerDeviceDropdown');
  await expect(menu.getByText('Audio output', { exact: true })).toBeVisible();
  await expect(menu.getByText('System default')).toBeVisible();
  await expect(menu.getByText('Kitchen')).toHaveCount(0);
  await device.press('Escape');
  await expect(menu).toBeHidden();
  await expect(row).toHaveClass(/album-row--now-playing/);
  expect(mutations).toEqual([]);
  await row.click({ button: 'right' });
  await page.locator('#playAlbumOption').hover();
  await page.locator('#playAlbumSubmenu [data-device-id="kitchen"]').click();
  await expect(page.locator('#spotifyMiniplayer audio')).toHaveCount(0);
  await expect(row).not.toHaveClass(/album-row--now-playing/);
  await expect(title).toHaveText('Spotify track');
  await expect(device).toHaveText('Kitchen');
  await device.click();
  await expect(menu.getByText('Connect to a device')).toBeVisible();
  await expect(menu.getByText('Kitchen')).toBeVisible();
  await expect(page.locator('#miniplayerVolume')).toHaveValue('30');
  await page.locator('#miniplayerPlayPause').click();
  await expect.poll(() => mutations.length).toBe(2);
  expect(mutations[0]).toMatch(/\/spotify\/play$/);
  expect(mutations[1]).toMatch(/\/spotify\/resume$/);
});

test('local output follows the player across tracks and falls back on disconnect', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices;
    window.speakers = [
      {
        kind: 'audiooutput',
        deviceId: 'receiver',
        label: 'Living room network receiver',
      },
    ];
    devices.enumerateDevices = async () => window.speakers;
    devices.selectAudioOutput = undefined;
    window.HTMLMediaElement.prototype.setSinkId = async function (id) {
      await Promise.resolve();
      this.sourceAtSwitch = this.getAttribute('src');
      Object.defineProperty(this, 'sinkId', { value: id, configurable: true });
    };
  });
  const row = await playAlbum(page);
  const audio = page.locator('.my-audio-player audio');
  const button = page.locator('#miniplayerDeviceBtn');
  const menu = page.locator('#miniplayerDeviceDropdown');
  const speaker = menu.getByRole('button', {
    name: 'Living room network receiver',
  });
  await button.click();
  await speaker.click();
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();
  await expect(button).toHaveText('Living room network receiver');
  await page.locator('#miniplayerNext').click();
  await expect(audio).toHaveJSProperty('sinkId', 'receiver');
  await expect(audio).toHaveJSProperty('paused', false);

  await page.reload();
  await row.locator('[data-my-audio]').click();
  await expect(audio).toHaveJSProperty('sinkId', 'receiver');
  await expect(audio).toHaveJSProperty('sourceAtSwitch', null);
  await expect(audio).toHaveJSProperty('paused', false);
  await button.click();
  await expect(speaker).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 375, height: 768 });
  await expect(button).toBeInViewport({ ratio: 1 });
  await expect(speaker).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#addAlbumFAB')).toBeHidden();
  await page.evaluate(() => {
    window.speakers = [];
    navigator.mediaDevices.dispatchEvent(new window.Event('devicechange'));
  });
  await expect(audio).toHaveJSProperty('sinkId', '');
  await expect(
    menu.getByRole('button', { name: 'System default' })
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(menu.getByText(/system sound settings/)).toBeVisible();
  await expect(speaker).toHaveCount(0);
  await menu.getByRole('button', { name: 'System default' }).click();
  await expect(page.locator('#addAlbumFAB')).toBeVisible();
});

test('a native output picker opens only from a user gesture', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.pickerCalls = 0;
    navigator.mediaDevices.selectAudioOutput = async () => {
      window.pickerCalls++;
      if (!navigator.userActivation.isActive) throw new Error('No activation');
      return { deviceId: 'office', label: 'Office <speaker>' };
    };
    window.HTMLMediaElement.prototype.setSinkId = async function (id) {
      this.selectedOutput = id;
    };
  });
  await playAlbum(page);
  const button = page.locator('#miniplayerDeviceBtn');
  await button.click();
  await expect.poll(() => page.evaluate(() => window.pickerCalls)).toBe(0);
  await expect(page.getByText('Find more audio outputs…')).toHaveCount(0);
  await page.getByRole('button', { name: 'Choose another output…' }).click();
  await expect(button).toHaveText('Office <speaker>');
  await expect(page.locator('.my-audio-player audio')).toHaveJSProperty(
    'selectedOutput',
    'office'
  );
});

test('microphone discovery requires confirmation and releases the input before listing speakers', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices;
    devices.selectAudioOutput = undefined;
    window.audioRequests = [];
    window.stopped = false;
    devices.enumerateDevices = async () =>
      window.stopped
        ? [{ kind: 'audiooutput', deviceId: 'living', label: 'Living room' }]
        : [{ kind: 'audiooutput', deviceId: '' }];
    devices.getUserMedia = async (constraints) => {
      window.audioRequests.push(constraints);
      return {
        getTracks: () => [
          {
            stop: () => {
              window.stopped = true;
            },
          },
        ],
      };
    };
  });
  await playAlbum(page);
  const trigger = page.locator('#miniplayerDeviceBtn');
  const menu = page.locator('#miniplayerDeviceDropdown');
  const discover = menu.getByRole('button', {
    name: 'Find more audio outputs…',
  });
  const dialog = page.getByRole('dialog', { name: 'Discover audio outputs' });
  await trigger.click();
  await discover.click();
  await expect(dialog.getByText(/microphone access/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.setViewportSize({ width: 375, height: 768 });
  await trigger.click();
  await discover.click();
  expect(await page.evaluate(() => window.audioRequests)).toEqual([]);
  await dialog.getByRole('button', { name: 'Allow discovery' }).click();
  await expect(menu.getByText('Living room')).toBeVisible();
  await expect(discover).toHaveCount(0);
  expect(await page.evaluate(() => window.audioRequests)).toEqual([
    { audio: true },
  ]);
  await expect(page.locator('.my-audio-player audio')).toHaveJSProperty(
    'paused',
    false
  );
});
