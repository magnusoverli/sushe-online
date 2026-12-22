const { expect } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const { zipSync } = require('fflate');
const { useTestAccount, reloadWithSidebar } = require('./test-account');

function silence(seconds = 2) {
  const wav = Buffer.alloc(44 + 16000 * seconds);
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

async function uploadFor(account, page) {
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

function useAudioUpload() {
  const account = useTestAccount();
  return (page) => uploadFor(account, page);
}
module.exports = { useAudioUpload, audioZip, silence };
