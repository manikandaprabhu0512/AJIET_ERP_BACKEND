const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { matchesPassword, isLegacyHash } = require('./passwords');

test('plain text matching preserves spaces and case', async () => {
  assert.equal(await matchesPassword(' Hello123 ', ' Hello123 '), true);
  assert.equal(await matchesPassword('hello123', 'Hello123'), false);
  assert.equal(await matchesPassword('Hello123', ' Hello123 '), false);
  assert.equal(await matchesPassword(undefined, 'Hello123'), false);
});

test('legacy accounts can log in without accepting the hash as their password', async () => {
  const stored = await bcrypt.hash('OldPassword123', 4);
  assert.equal(isLegacyHash(stored), true);
  assert.equal(await matchesPassword('OldPassword123', stored), true);
  assert.equal(await matchesPassword('WrongPassword', stored), false);
  assert.equal(await matchesPassword(stored, stored), false);
});
