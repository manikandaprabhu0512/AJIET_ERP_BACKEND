const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sendPhoneOtp, normalizeMobile } = require('./phoneOtp');
test('normalizes local and prefixed Indian numbers', () => {
  assert.equal(normalizeMobile('9876543210'), '919876543210');
  assert.equal(normalizeMobile('+91 9876543210'), '919876543210');
});
test('sends the configured template and rejects gateway errors', async () => {
  const env = { SMS_API_KEY: 'test' };
  await sendPhoneOtp('919876543210', '1234', { env, fetchImpl: async url => {
    assert.equal(url.searchParams.get('dest_mobileno'), '919876543210');
    assert.match(url.searchParams.get('message'), /1234/);
    return { ok: true, text: async () => 'Message submitted successfully' };
  } });
  await assert.rejects(sendPhoneOtp('919876543210', '1234', {
    env, fetchImpl: async () => ({ ok: true, text: async () => 'Invalid API key' }),
  }), { status: 502 });
});
