const { it } = require('node:test');
const assert = require('node:assert/strict');

it('ignores a late cover decode after replacement or form reset', async () => {
  const { createManualCover } =
    await import('../src/js/modules/manual-album-cover.js');
  const input = { setCustomValidity() {} };
  const zone = {
    classList: { remove() {} },
    addEventListener(name, handler) {
      this[name] = handler;
    },
    replaceChildren(image) {
      this.preview = image;
    },
  };
  const reads = [];
  const errors = [];
  const cover = createManualCover({
    input,
    zone,
    showToast: (message) => errors.push(message),
    decode: () => {
      const read = Promise.withResolvers();
      reads.push(read);
      return read.promise;
    },
    createTransfer() {
      const files = [];
      return { files, items: { add: (file) => files.push(file) } };
    },
  });
  const drop = (size) =>
    zone.drop({
      preventDefault() {},
      dataTransfer: { files: [{ type: 'image/png', size }] },
    });
  const original = drop(100);
  const replacement = drop(200);
  reads[1].resolve('second');
  await replacement;
  reads[0].resolve('first');
  await original;
  await drop(6 * 1024 * 1024);
  assert.equal(input.files[0].size, 200);
  assert.equal(zone.preview, 'second');
  const pending = drop(300);
  cover.reset();
  zone.preview = null;
  reads[2].resolve('late');
  await pending;
  assert.equal(zone.preview, null);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /5 MB/);
  assert.equal(input.value, '');
});
