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

test('review a ZIP, play converted audio, and delete it', async ({ page }) => {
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
  await modal.locator('input[type=file]').setInputFiles({
    name: 'music.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'music/02 Song.wav': silence() })),
  });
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
