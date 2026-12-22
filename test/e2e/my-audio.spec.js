const { test, expect } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const { zipSync } = require('fflate');
const { useTestAccount, reloadWithSidebar } = require('./test-account');

const account = useTestAccount();
function silence() {
  const wav = Buffer.alloc(32044);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
}

function audioZip(entries = { 'track.wav': silence() }, options) {
  return {
    name: 'album.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync(entries, options)),
  };
}

async function openUpload(page) {
  const api = await account.signIn(page);
  const list = await api.post('/api/lists', {
    data: {
      name: 'Audio test',
      data: [{ artist: 'Local artist', album: randomUUID() }],
    },
  });
  const id = (await list.json())._id;
  await reloadWithSidebar(page);
  await page.locator(`#listNav [data-list-id="${id}"]`).click();
  const row = page.locator('.album-rows-container .album-row').first();
  await row.click({ button: 'right' });
  await page.locator('#myAudioOption').click();
  const modal = page.locator('.ma-dialog');
  await expect(modal.locator('input[type=file]')).toBeVisible();
  return { row, modal };
}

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
  await expect(row.locator('[data-my-audio]')).toBeVisible();
  await page.setViewportSize({ width: 375, height: 768 });
  const card = page.locator('.mobile-album-list .album-card');
  await expect(card.locator('[data-my-audio]')).toBeVisible();
  // The floating button animates to its new position on viewport changes.
  await expect
    .poll(async () => {
      const fab = await page.locator('#addAlbumFAB').boundingBox();
      const player = await page.locator('.my-audio-player').boundingBox();
      return fab.y + fab.height <= player.y;
    })
    .toBe(true);
  await card.locator('[data-album-menu-btn]').click();
  await page.locator('[data-action="my-audio"]').click();
  page.once('dialog', (d) => d.accept());
  await modal.locator('[data-remove]').click();
  await expect(modal.locator('[data-remove]')).toHaveCount(0);
});
