const { test, expect } = require('@playwright/test');
const { useAudioUpload, audioZip, silence } = require('./my-audio-fixture');
const openUpload = useAudioUpload();

test('a ZIP shows live progress across reopening, then supports cancel and retry', async ({
  page,
}) => {
  const { row, modal } = await openUpload(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: 128 * 1024,
  });
  const zip = audioZip(
    { 'track.wav': silence(), 'cover.jpg': new Uint8Array(1024 * 1024) },
    { level: 0 }
  );
  const input = modal.locator('input[type=file]');
  await input.setInputFiles(zip);
  const bar = modal.getByRole('progressbar', { name: 'Uploading audio' });
  await expect.poll(() => bar.evaluate((el) => el.value)).toBeGreaterThan(0);
  await expect(modal).toContainText(/\d+%/);
  await expect(modal).toContainText('MiB / 1.0 MiB');
  await page.keyboard.press('Escape');
  await row.click({ button: 'right' });
  await page.locator('#myAudioOption').click();
  await expect(bar).toBeVisible();
  await page.setViewportSize({ width: 375, height: 750 });
  await expect(modal.getByText('Cancel upload')).toBeInViewport({ ratio: 1 });
  await modal.getByText('Cancel upload').click();
  await expect(input).toHaveValue('');
  await expect(modal.getByRole('alert')).toBeEmpty();

  await cdp.detach();
  await input.setInputFiles(zip);
  await expect(modal.getByLabel('Track title')).toBeVisible();
  await modal.getByText('Discard').click();
  await expect(input).toBeVisible();
});

test('retrying one chunk preserves the ZIP and other files in the selection', async ({
  page,
}) => {
  const { modal } = await openUpload(page);
  const limit = 8 * 1024 * 1024;
  const requests = [];
  await page.route('**/api/my-audio/uploads/*/chunks/*', async (route) => {
    const req = route.request();
    const index = Number(req.url().split('/').pop());
    requests.push([index, req.postDataBuffer().length]);
    // Simulate a gateway losing the response after the origin saved the bytes.
    if (requests.length === 2) {
      const response = await route.fetch();
      expect(response.status()).toBe(204);
      await route.fulfill({ status: 503 });
    } else await route.continue();
  });
  const zip = audioZip(
    { '01 Song.wav': silence(), 'cover.jpg': new Uint8Array(limit) },
    { level: 0 }
  );
  const single = {
    name: '02 Encore.wav',
    mimeType: 'audio/wav',
    buffer: silence(),
  };
  await modal.locator('input[type=file]').setInputFiles([zip, single]);
  await expect(modal.getByLabel('Track title')).toHaveCount(2);
  expect(
    await modal
      .getByLabel('Track title')
      .evaluateAll((fields) => fields.map((el) => el.value))
  ).toEqual(['Song', 'Encore']);
  const tail = zip.buffer.length - limit;
  expect(requests).toEqual([
    [0, limit],
    [1, tail],
    [1, tail],
    [2, single.buffer.length],
  ]);
  await modal.getByText('Discard').click();
  await expect(modal.locator('input[type=file]')).toBeVisible();
});

test('a stalled transfer releases the file picker and explains how to retry', async ({
  page,
}) => {
  const { modal } = await openUpload(page);
  await page.clock.install();
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/api/my-audio/uploads?*', async (route) => {
    await pending;
    await route.abort();
  });
  const input = modal.locator('input[type=file]');
  try {
    await input.setInputFiles(audioZip());
    await expect(
      modal.getByRole('progressbar', { name: 'Uploading audio' })
    ).toBeVisible();
    await page.clock.fastForward(91_000);
    await expect(modal.getByRole('alert')).toContainText('Upload stalled');
    await expect(input).toHaveValue('');
    await expect(input).toBeEnabled();
  } finally {
    release();
  }
});

test('a rejected ZIP upload explains the size limit and resets the file picker', async ({
  page,
}) => {
  const { modal } = await openUpload(page);
  const input = modal.locator('input[type=file]');
  await page.route('**/api/my-audio/uploads?*', (route) =>
    route.fulfill({ status: 413 })
  );
  await input.setInputFiles(audioZip());
  await expect(modal.getByRole('alert')).toContainText('server size limit');
  await expect(input).toHaveValue('');
  await expect(modal.getByRole('progressbar')).toBeHidden();
});

test('permanent chunk failures stop immediately and release the upload slot', async ({
  page,
}) => {
  const { modal } = await openUpload(page);
  let attempts = 0;
  const pattern = '**/api/my-audio/uploads/*/chunks/*';
  await page.route(pattern, (route) => {
    attempts++;
    return route.fulfill({ status: 413 });
  });
  const input = modal.locator('input[type=file]');
  await input.setInputFiles(audioZip());
  await expect(modal.getByRole('alert')).toContainText('server size limit');
  expect(attempts).toBe(1);
  await page.unroute(pattern);
  await input.setInputFiles(audioZip());
  await expect(modal.getByLabel('Track title')).toBeVisible();
  await modal.getByText('Discard').click();
  await expect(input).toBeVisible();
});

test('review a ZIP, play converted audio, and delete it', async ({ page }) => {
  const { row, modal } = await openUpload(page);
  await modal
    .locator('input[type=file]')
    .setInputFiles(audioZip({ 'music/02 Song.wav': silence() }));
  await expect(modal.getByLabel('Track title')).toHaveValue('Song');
  await modal.getByRole('button', { name: 'Confirm and convert' }).click();
  await expect(modal.getByText('Conversion complete')).toBeVisible();
  await expect(modal.getByRole('status')).toHaveText(
    'Your track is ready to play.'
  );
  await expect(modal.locator('input[type=file]')).toHaveCount(0);
  // Browsers without output routing must still play through the default.
  await page.evaluate(() => {
    window.HTMLMediaElement.prototype.setSinkId = undefined;
  });
  await modal.locator('[data-play]').click();
  const audio = page.locator('.my-audio-player audio');
  await expect(audio).toHaveAttribute('src', /my-audio\/tracks/);
  await expect
    .poll(() => audio.evaluate((el) => el.currentTime))
    .toBeGreaterThan(0);
  const result = await page.request.get(await audio.getAttribute('src'), {
    headers: { Range: 'bytes=0-9' },
  });
  expect(result.status()).toBe(206);
  expect((await result.body()).length).toBe(10);
  await expect(
    row.locator('.album-badge-strip > [data-my-audio]:last-child')
  ).toBeVisible();
  await expect(page.locator('#miniplayerTrack')).toHaveText('Song');
  await expect(page.locator('#miniplayerDeviceBtn')).toBeHidden();
  await expect(audio).not.toHaveAttribute('controls', '');
  await page.setViewportSize({ width: 375, height: 768 });
  const card = page.locator('.mobile-album-list .album-card');
  await expect(
    card.locator('.g-mcard-rail > [data-my-audio]:last-child')
  ).toBeVisible();
  // The floating button animates to its new position on viewport changes.
  await expect
    .poll(async () => {
      const fab = await page.locator('#addAlbumFAB').boundingBox();
      const player = await page.locator('.my-audio-player').boundingBox();
      return fab.y + fab.height <= player.y;
    })
    .toBe(true);
  await expect(page.locator('#miniplayerNext')).toBeInViewport({ ratio: 1 });
  await card.locator('[data-album-menu-btn]').click();
  await page.locator('[data-action="my-audio"]').click();
  page.once('dialog', (d) => d.accept());
  await modal.locator('[data-remove]').click();
  await expect(modal.locator('[data-remove]')).toHaveCount(0);
  await expect(audio).toHaveCount(0);
});

test('review keeps filenames optional and shows progress and failures by track', async ({
  page,
}) => {
  const { modal } = await openUpload(page);
  await modal
    .locator('input[type=file]')
    .setInputFiles(
      audioZip({ '01 Night.wav': silence(), '02 Dawn.wav': silence() })
    );
  await expect(modal.getByLabel('Disc')).toHaveCount(0);
  await expect(modal.getByText('01 Night.wav')).toBeHidden();
  await modal.getByRole('button', { name: 'File names' }).click();
  await expect(modal.getByText('01 Night.wav')).toBeVisible();
  const tracks = ['Night', 'Dawn'].map((title, index) => ({
    disc: 1,
    position: index + 1,
    title,
    duration: 1000,
    status: index ? 'queued' : 'converting',
    percent: index ? 0 : 46,
  }));
  const job = {
    id: 'test',
    status: 'processing',
    total: 2,
    completed: 0,
    errors: [],
    conversion: { albumId: 'album', album: 'Moon', artist: 'Artist', tracks },
  };
  await page.route('**/api/my-audio', (route) =>
    route.fulfill({ json: { job, tracks: [] } })
  );
  await modal.getByText('Confirm and convert').click();
  await expect(
    modal.getByRole('progressbar', { name: 'Night' })
  ).toHaveJSProperty('value', 46);
  await expect(modal.getByText('Queued')).toBeVisible();
  await expect(modal.locator('input[type=file]')).toHaveCount(0);
  await expect(modal.locator('[data-play]')).toHaveCount(0);
  Object.assign(tracks[0], { status: 'ready', percent: 100 });
  Object.assign(tracks[1], {
    status: 'failed',
    error: 'Storage quota exceeded',
  });
  Object.assign(job, {
    status: 'done',
    completed: 2,
    errors: ['Storage quota exceeded'],
  });
  await expect(modal.getByRole('status')).toContainText(
    '1 of 2 ready to play. 1 failed.'
  );
  await expect(modal.locator('[data-state=failed]')).toContainText('Dawn');
  await expect(modal.getByText('Storage quota exceeded')).toBeVisible();
});
