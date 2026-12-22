const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync, mkdtempSync, rmSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { zipSync } = require('fflate');
const sharp = require('sharp');
const {
  createExtensionPackage,
  validateExtensionPackage,
  writeExtensionPackage,
  extensionDir,
  extensionPackageFiles,
} = require('../../scripts/package-extension');

test('the release package includes every worker, content-script, and extension-page dependency', () => {
  const { entries, manifest } = validateExtensionPackage(
    createExtensionPackage()
  );
  const files = Object.keys(entries);
  const worker = Buffer.from(
    entries[manifest.background.service_worker]
  ).toString('utf8');
  const imports = worker.match(/importScripts\(([\s\S]*?)\);/)[1];
  const dependencies = [
    manifest.background.service_worker,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts.flatMap((script) => script.js),
    ...manifest.web_accessible_resources.flatMap(({ resources }) => resources),
    ...Array.from(imports.matchAll(/'([^']+)'/g), (match) => match[1]),
  ];
  for (const page of [manifest.options_page, manifest.action.default_popup]) {
    dependencies.push(page);
    const html = readFileSync(path.join(extensionDir, page), 'utf8');
    dependencies.push(
      ...Array.from(
        html.matchAll(/<script[^>]+src="([^"]+)"/g),
        (match) => match[1]
      )
    );
    dependencies.push(
      ...Array.from(
        html.matchAll(/<link[^>]+href="([^"]+)"/g),
        (match) => match[1]
      )
    );
  }
  // Fonts and images the stylesheet loads must ship too.
  const css = readFileSync(path.join(extensionDir, 'extension-ui.css'), 'utf8');
  dependencies.push(
    ...Array.from(
      css.matchAll(/url\('((?!data:)[^']+)'\)/g),
      (match) => match[1]
    )
  );
  for (const file of dependencies)
    assert.ok(files.includes(file), `Missing packaged dependency: ${file}`);
  for (const file of files)
    assert.ok(
      existsSync(path.join(extensionDir, file)),
      `Missing package source: ${file}`
    );
});

test('packaged extension icons match their declared dimensions', async () => {
  const { entries, manifest } = validateExtensionPackage(
    createExtensionPackage()
  );
  for (const [size, file] of Object.entries(manifest.icons)) {
    const { width, height } = await sharp(
      Buffer.from(entries[file])
    ).metadata();
    assert.deepEqual([width, height], [Number(size), Number(size)], file);
  }
});

test('the release ZIP includes the runtime icon only once', () => {
  const { entries, manifest } = validateExtensionPackage(
    createExtensionPackage()
  );
  const icon = manifest.icons['128'];
  const bytes = Buffer.from(entries[icon]);
  const copies = Object.keys(entries).filter((name) =>
    bytes.equals(entries[name])
  );
  assert.deepEqual(copies, [icon]);
  assert.equal(Object.hasOwn(entries, 'store-icon-128.png'), false);
});

test('the written upload ZIP has an exact root manifest and preserves all packaged file bytes', (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'sushe-package-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const output = path.join(directory, 'extension.zip');
  const result = writeExtensionPackage(output);
  const archive = readFileSync(output);
  const { entries, manifest } = validateExtensionPackage(archive);
  assert.equal(result.destination, output);
  assert.equal(result.version, manifest.version);
  assert.equal(result.fileCount, Object.keys(entries).length);
  assert.equal(result.bytes, archive.length);
  assert.ok(Object.hasOwn(entries, 'manifest.json'));
  assert.deepEqual(Object.keys(entries).sort(), extensionPackageFiles().sort());
  for (const [name, bytes] of Object.entries(entries)) {
    assert.deepEqual(
      Buffer.from(bytes),
      readFileSync(path.join(extensionDir, name)),
      `Corrupted ZIP content: ${name}`
    );
  }
});

for (const prefix of ['./', 'extension/']) {
  test(`rejects ${prefix}manifest.json before extraction can hide the invalid ZIP layout`, () => {
    const archive = zipSync({
      [`${prefix}manifest.json`]: readFileSync(
        path.join(extensionDir, 'manifest.json')
      ),
    });
    assert.throws(
      () => validateExtensionPackage(archive),
      /manifest.json directly at its root/
    );
  });
}

test('rejects noncanonical member paths even when a valid root manifest is present', () => {
  for (const name of [
    './background.js',
    '../background.js',
    '/background.js',
    'icons\\icon128.png',
  ]) {
    const archive = zipSync({
      'manifest.json': readFileSync(path.join(extensionDir, 'manifest.json')),
      [name]: Buffer.from('test'),
    });
    assert.throws(
      () => validateExtensionPackage(archive),
      /Invalid extension ZIP entry/
    );
  }
});

test('rejects an invalid manifest at the ZIP root', () => {
  const archive = zipSync({ 'manifest.json': Buffer.from('{}') });
  assert.throws(() => validateExtensionPackage(archive), /valid Manifest V3/);
});
