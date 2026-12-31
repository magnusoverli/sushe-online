const { test, expect } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Pool } = require('pg');
const { useTestAccount } = require('./test-account');

const admin = useTestAccount({ role: 'admin' });
test('private audio transfers use settings dialogs and recover missing files', async ({
  page,
}, testInfo) => {
  // Only run a real installation-wide backup on a dedicated local fixture.
  const root = process.env.E2E_AUDIO_BACKUP_DIR;
  test.skip(
    !root || root !== process.env.AUDIO_DIR,
    'Requires an isolated audio backup fixture'
  );
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const album = randomUUID();
  const dialog = page.locator('#audioBackupModal');
  const tracks = [];
  async function addRecording(data) {
    const id = randomUUID();
    const file = path.join(root, id + '.m4a');
    await fs.writeFile(file, data, { flag: 'wx' });
    tracks.push({ id, file, data });
    await pool.query(
      "INSERT INTO audio_tracks (id,album_id,user_id,title,bytes,disc,position,duration_ms) VALUES ($1,$2,$3,'Test', $4,1,$5,1000)",
      [id, album, admin.id, data.length, tracks.length]
    );
  }
  async function downloadBackup(previous) {
    await page.locator('#downloadAudioBackupBtn').click();
    if (previous) {
      await dialog.getByLabel('Backup type').selectOption('incremental');
      await dialog.locator('input').setInputFiles(previous);
    }
    await page.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath(previous ? 'incremental.png' : 'backup.png'),
    });
    const downloading = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download backup' }).click();
    const download = await downloading;
    const archive = testInfo.outputPath(download.suggestedFilename());
    await download.saveAs(archive);
    await expect(dialog).toContainText('Backup sent');
    await dialog.getByText('Done').click();
    await expect(dialog).toHaveCount(0);
    return archive;
  }
  try {
    await fs.mkdir(root, { recursive: true });
    await pool.query(
      "INSERT INTO albums(album_id,artist,album) VALUES ($1,'Test','Backup')",
      [album]
    );
    await addRecording(Buffer.alloc(8 * 1024 * 1024, 51));
    await admin.signIn(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page
      .locator(
        '[data-category="admin"]:visible, [data-settings-section="admin"]:visible'
      )
      .click();
    await page.locator('#settings-backup > summary').click();
    await expect(page.locator('#audioIntegrity')).toContainText('Missing');
    const full = await downloadBackup();
    await addRecording(Buffer.alloc(128, 42));
    const increment = await downloadBackup(full);
    expect((await fs.stat(increment)).size).toBeLessThan(1024);
    for (const track of tracks) await fs.unlink(track.file);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#restoreAudioBackupBtn').click();
    await dialog.locator('input').setInputFiles([increment, full]);
    await expect(
      dialog.getByText('Restore audio', { exact: true }).last()
    ).toBeInViewport();
    await dialog.getByRole('button', { name: 'Restore audio' }).click();
    await expect(dialog).toContainText('2 recordings restored');
    for (const { data, file } of tracks)
      expect((await fs.readFile(file)).equals(data)).toBe(true);
    await page.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath('restored.png'),
    });
  } finally {
    await pool.query('DELETE FROM audio_tracks WHERE album_id=$1', [album]);
    await pool.query('DELETE FROM albums WHERE album_id=$1', [album]);
    await pool.end();
    for (const { file } of tracks) await fs.rm(file, { force: true });
  }
});
