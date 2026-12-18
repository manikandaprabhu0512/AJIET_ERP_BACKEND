const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const jwt = require('jsonwebtoken');

function response() {
  return { code: 200, body: null, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, set() {} };
}
function controller({ role = 'student', first = true, fallback = false, smtpFailure = false } = {}) {
  const user = { id: 10, username: 'EC0001', role, email: 'registered@example.com', password_hash: 'hash', is_first_login: first };
  const faculty = { faculty_id: 'EC0001', name: 'Test Faculty', email: user.email, password_hash: 'hash', is_first_login: first, is_hod: role === 'hod' };
  let writes = 0, starts = 0;
  const db = { query: async sql => {
    if (sql.includes('LEFT JOIN student_profiles')) return [fallback ? [] : [user]];
    if (sql.includes('JOIN departments')) return [[faculty]];
    if (sql.startsWith('UPDATE')) { writes++; return [{ affectedRows: 1 }]; }
    if (sql.includes('FROM hod_profiles')) return [[{ is_active: true }]];
    if (sql.includes('FROM users')) return [['student', 'faculty'].includes(role) ? [user] : []];
    if (sql.includes('FROM faculty')) return [role === 'faculty' ? [faculty] : []];
    throw new Error(`Unexpected query: ${sql}`);
  } };
  const exports = {};
  const dependencies = {
    '../services/passwords': { matchesPassword: async password => password === 'correct' },
    jsonwebtoken: jwt, '../config/db': db,
    '../services/registrationImages': {},
    '../services/superAdminSeed': { ensureDefaultSuperAdmin: async () => {} },
    '../services/accountBlockSchema': { ensureAccountBlockColumns: async () => {} },
    '../services/hodProfiles': { createHodProfileService: () => ({ prepareLogin: async user => ({ user }) }) }, '../services/otpMailer': { sendFirstLoginOtp() {} },
    '../services/firstLoginOtp': { createFirstLoginService: () => ({
      start: async () => { starts++; if (smtpFailure) throw Object.assign(new Error('Email delivery failed'), { status: 503 }); return { challengeToken: 'opaque', requiresFirstTimeFlow: true }; },
      complete: async () => ({ ...user, isFirstLogin: false }),
    }) },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'authController.js'), 'utf8'), {
    exports, require: name => dependencies[name], process: { env: { JWT_SECRET: 'test-secret' } }, console: { error() {} },
  });
  return { exports, writes: () => writes, starts: () => starts };
}

test('students and faculty receive a challenge without a JWT on first login, including legacy faculty and HOD', async () => {
  for (const options of [{ role: 'student' }, { role: 'faculty' }, { role: 'faculty', fallback: true }, { role: 'hod', fallback: true }]) {
    const c = controller(options); const res = response();
    await c.exports.login({ body: { username: 'ec0001', password: 'correct' } }, res);
    assert.equal(res.code, 200);
    assert.equal(res.body.challengeToken, 'opaque');
    assert.equal(res.body.token, undefined);
    assert.equal(c.starts(), 1);
  }
});

test('invalid credentials and SMTP errors cannot become successful logins', async () => {
  let c = controller(), res = response();
  await c.exports.login({ body: { username: 'EC0001', password: 'wrong' } }, res);
  assert.equal(res.code, 401); assert.equal(c.starts(), 0);
  c = controller({ smtpFailure: true }); res = response();
  await c.exports.login({ body: { username: 'EC0001', password: 'correct' } }, res);
  assert.equal(res.code, 503); assert.equal(res.body.token, undefined);
});

test('returning users including HOD receive JWTs', async () => {
  for (const options of [{ first: false }, { role: 'faculty', first: false }, { role: 'hod', fallback: true, first: false }]) {
    const c = controller(options), res = response();
    await c.exports.login({ body: { username: 'EC0001', password: 'correct' } }, res);
    assert.equal(res.code, 200); assert.ok(res.body.token); assert.equal(c.starts(), 0);
    assert.equal(jwt.verify(res.body.token, 'test-secret').role, options.role || 'student');
  }
});

test('the old password endpoint cannot bypass verification for students or faculty', async () => {
  for (const role of ['student', 'faculty']) {
    const c = controller({ role }), res = response();
    await c.exports.updatePassword({ body: { username: 'EC0001', newPassword: 'NewPassword123' } }, res);
    assert.equal(res.code, 403); assert.equal(c.writes(), 0);
  }
});

test('only completion issues a dashboard JWT with first-login flag cleared', async () => {
  const c = controller(), res = response();
  await c.exports.completeFirstLogin({ body: {} }, res);
  assert.ok(res.body.token); assert.equal(res.body.user.isFirstLogin, false);
});

test('protected routes reject pre-verification JWTs, including registration tokens', async () => {
  for (const first of [true, false]) {
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../middleware/auth.js'), 'utf8'), {
      module, process: { env: { JWT_SECRET: 'test-secret' } },
      require: name => name === 'jsonwebtoken' ? jwt : name === '../services/accountBlockSchema'
        ? { ensureAccountBlockColumns: async () => {} }
        : { query: async () => [[{ is_first_login: first }]] },
    });
    let next = false; const res = response();
    const token = jwt.sign({ id: 10, username: 'EC0001', role: 'faculty' }, 'test-secret');
    await module.exports({ headers: { authorization: `Bearer ${token}` } }, res, () => { next = true; });
    assert.equal(next, !first); assert.equal(res.code, first ? 403 : 200);
  }
});

test('HOD password completion and subsequent login issue a JWT without profile setup', async () => {
  const c = controller({ role: 'hod', fallback: true, first: false });
  let res = response();
  await c.exports.completeFirstLogin({ body: {} }, res);
  assert.ok(res.body.token);
  assert.equal(res.body.requiresProfileCompletion, undefined);
  res = response();
  await c.exports.login({ body: { username: 'EC0001', password: 'correct' } }, res);
  assert.ok(res.body.token);
  assert.equal(res.body.requiresProfileCompletion, undefined);
});

test('HOD JWTs require verification and an active account, not profile completion', async () => {
  for (const [first, active, completed] of [[true, true, true], [false, true, false], [false, false, true], [false, true, true]]) {
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../middleware/auth.js'), 'utf8'), {
      module, process: { env: { JWT_SECRET: 'test-secret' } },
      require: name => name === 'jsonwebtoken' ? jwt : name === '../services/accountBlockSchema'
        ? { ensureAccountBlockColumns: async () => {} }
        : { query: async () => [[{ is_first_login: first, is_active: active, completed_at: completed ? '2026-12-08' : null }]] },
    });
    let next = false; const res = response();
    await module.exports({ headers: { authorization: `Bearer ${jwt.sign({ username: 'HODAB', role: 'hod' }, 'test-secret')}` } }, res, () => { next = true; });
    assert.equal(next, !first && active);
  }
});

test('settings password changes store the exact new text and synchronize faculty and HOD', async () => {
  const legacy = await require('bcryptjs').hash('OldPassword123', 4);
  for (const role of ['student', 'faculty', 'hod']) {
    for (const stored of ['OldPassword123', legacy]) {
      const writes = [];
      const exports = {};
      const connection = {
        beginTransaction: async () => {}, commit: async () => {},
        rollback: async () => {}, release() {},
        query: async (sql, params) => { writes.push({ sql, params }); return [{ affectedRows: 1 }]; },
      };
      const db = {
        query: async () => [[{ id: 10, password_hash: stored, role }]],
        getConnection: async () => connection,
      };
      vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'authController.js'), 'utf8'), {
        exports, console, process,
        require: name => {
          if (name === '../config/db') return db;
          if (name === '../services/firstLoginOtp') return { createFirstLoginService: () => ({}) };
          if (name === '../services/hodProfiles') return { createHodProfileService: () => ({}) };
          if (name === '../services/otpMailer') return {};
          return require(name);
        },
      });
      const res = response();
      await exports.changePassword({
        user: { id: 10, username: 'EC0001', role },
        body: { currentPassword: 'OldPassword123', newPassword: ' ExactNewPassword123 ', confirmPassword: ' ExactNewPassword123 ' },
      }, res);
      assert.equal(res.code, 200);
      assert.equal(writes.length, role === 'student' ? 1 : 2);
      assert.ok(writes.every(write => write.params[0] === ' ExactNewPassword123 '));
    }
  }
});
