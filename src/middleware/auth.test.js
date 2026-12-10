const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
function fixture(jwtError, dbError) {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'auth.js'), 'utf8'), { module, process: { env: {} }, console: { error() {} }, require: name => name === 'jsonwebtoken' ? { verify: () => { if (jwtError) throw { name: jwtError }; return { role: 'faculty', id: 1, username: 'EC0001' }; } } : { query: async () => { if (dbError) throw { code: 'DB_UNAVAILABLE' }; return [[{ is_first_login: false }]]; } } });
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  return { verify: module.exports, res };
}
test('expired and invalid JWTs have explicit authentication codes', async () => {
  for (const [name, code] of [['TokenExpiredError', 'AUTH_SESSION_EXPIRED'], ['JsonWebTokenError', 'AUTH_SESSION_INVALID']]) {
    const f = fixture(name); await f.verify({ headers: { authorization: 'Bearer old-token' } }, f.res, () => assert.fail('must reject'));
    assert.equal(f.res.code, 401); assert.equal(f.res.body.code, code);
  }
});
test('database outages are not misreported as expired sessions', async () => {
  const f = fixture(null, true); await f.verify({ headers: { authorization: 'Bearer token' } }, f.res, () => assert.fail('must reject'));
  assert.equal(f.res.code, 503); assert.equal(f.res.body.code, undefined);
});
test('a valid authenticated faculty session continues to its endpoint', async () => {
  const f = fixture(); let passed = false; await f.verify({ headers: { authorization: 'Bearer token' } }, f.res, () => { passed = true; }); assert.equal(passed, true);
});
