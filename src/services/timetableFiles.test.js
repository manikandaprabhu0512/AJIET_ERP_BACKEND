const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { RegistrationImageError, matchesImageType } = require('./registrationImages');

function service() {
  const calls = {};
  const cloudinary = {
    config() {},
    url: (id, options) => { calls.url = { id, options }; return 'signed-image-url'; },
    utils: { private_download_url: (id, format, options) => { calls.url = { id, format, options }; return 'signed-pdf-url'; } },
    uploader: {
      upload_stream: (options, done) => {
        calls.upload = options;
        return { on() { return this; }, end(buffer) { calls.buffer = buffer; done(null, { public_id: options.public_id }); } };
      },
      destroy: async (id, options) => { calls.deleted = { id, options }; return { result: 'ok' }; },
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'timetableFiles.js'), 'utf8'), {
    module, Buffer, Date, process: { env: { cloudinary_cloud_name: 'test', cloudinary_api_key: 'test', cloudinary_api_secret: 'test' } },
    require: (name) => name === 'cloudinary' ? { v2: cloudinary } : name === './registrationImages' ? { RegistrationImageError, matchesImageType } : require(name),
  });
  return { ...module.exports, calls };
}

test('uploads PDFs as authenticated raw assets and creates an expiring signed link', async () => {
  const storage = service();
  const file = { mimetype: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n test') };
  const asset = await storage.uploadTimetable(file, 20);
  assert.equal(asset.resourceType, 'raw');
  assert.match(asset.publicId, /^ajiet-erp\/faculty\/timetables\/20\/.+\.pdf$/);
  assert.equal(storage.calls.upload.type, 'authenticated');
  assert.equal(storage.calls.upload.overwrite, false);
  assert.equal(storage.timetableUrl(asset), 'signed-pdf-url');
  assert.equal(storage.calls.url.options.resource_type, 'raw');
  assert.ok(storage.calls.url.options.expires_at > Date.now() / 1000);
  await storage.deleteTimetable(asset);
  assert.equal(storage.calls.deleted.options.resource_type, 'raw');
});

test('uploads validated images with signed authenticated delivery', async () => {
  const storage = service();
  const asset = await storage.uploadTimetable({ mimetype: 'image/png', buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]) }, 20);
  assert.equal(asset.resourceType, 'image');
  assert.equal(storage.timetableUrl(asset), 'signed-image-url');
  assert.equal(storage.calls.url.options.sign_url, true);
});

test('rejects empty, oversized, unsupported and mismatched files before upload', () => {
  const storage = service();
  for (const file of [null, { mimetype: 'application/pdf', buffer: Buffer.alloc(0) },
    { mimetype: 'application/pdf', buffer: Buffer.alloc(5 * 1024 * 1024 + 1) },
    { mimetype: 'image/png', buffer: Buffer.from('%PDF-1.4') },
    { mimetype: 'text/html', buffer: Buffer.from('<html>') }]) {
    assert.throws(() => storage.validateTimetable(file), RegistrationImageError);
  }
  assert.equal(storage.calls.upload, undefined);
});
