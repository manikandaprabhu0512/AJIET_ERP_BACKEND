const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { validateHodProfile } = require('../services/hodProfiles');

function fixture({ invalidSession = false, failSignature = false } = {}) {
  const calls = [], cleaned = [];
  const exports = {};
  const dependencies = {
    '../config/db': {},
    '../services/hodProfiles': { validateHodProfile, createHodProfileService: () => ({
      checkSetup: async () => { if (invalidSession) throw Object.assign(new Error('Expired session'), { status: 401 }); },
      complete: async (...args) => { calls.push(args); return { message: 'Saved' }; },
    }) },
    '../services/registrationImages': {
      uploadHodPhoto: async (file, ids) => { assert.equal(file.name, 'photo'); ids.push('photo-id'); return 'photo-id'; },
      uploadHodSignature: async (file, ids) => { if (failSignature) throw Object.assign(new Error('Invalid signature'), { status: 400 }); assert.equal(file.name, 'signature'); ids.push('signature-id'); return 'signature-id'; },
      deleteRegistrationImages: async ids => cleaned.push(...ids),
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'hodProfileController.js'), 'utf8'), { exports, require: name => dependencies[name], console: { error() {} } });
  return { complete: exports.complete, calls, cleaned };
}
const body = { profileToken: 'token', title: 'Dr.', fullName: 'TEST HOD', mobile: '9876543210', mobileCountryCode: '+91' };
function response() { return { code: 200, set() {}, status(n) { this.code = n; return this; }, json(data) { this.body = data; } }; }

test('HOD setup accepts optional images, and passes both uploaded public IDs to storage', async () => {
  for (const files of [{}, { profilePhoto: [{ name: 'photo' }], signature: [{ name: 'signature' }] }]) {
    const f = fixture(), res = response();
    await f.complete({ body, files }, res);
    assert.equal(res.code, 200);
    assert.equal(f.calls[0][2], files.profilePhoto ? 'photo-id' : null);
    assert.equal(f.calls[0][3], files.signature ? 'signature-id' : null);
    assert.equal(f.cleaned.length, 0);
  }
});

test('rejected signature cleans up the already-uploaded photo and does not save a profile', async () => {
  const f = fixture({ failSignature: true }), res = response();
  await f.complete({ body, files: { profilePhoto: [{ name: 'photo' }], signature: [{ name: 'signature' }] } }, res);
  assert.equal(res.code, 400);
  assert.deepEqual(f.cleaned, ['photo-id']);
  assert.equal(f.calls.length, 0);
});

test('invalid setup sessions cannot trigger image uploads', async () => {
  const f = fixture({ invalidSession: true }), res = response();
  await f.complete({ body, files: { profilePhoto: [{ name: 'photo' }] } }, res);
  assert.equal(res.code, 401);
  assert.equal(f.cleaned.length, 0);
  assert.equal(f.calls.length, 0);
});
