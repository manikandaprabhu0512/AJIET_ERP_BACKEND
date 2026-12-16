const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { createFirstLoginService, hash } = require('./firstLoginOtp');

// In-memory SQL adapter: production service runs unchanged, including transactions.
async function fixture(role = 'student', source = 'users') {
  let time = Date.now(), row, backup;
  const account = { email: 'registered@example.com', password_hash: await bcrypt.hash('Initial123', 4), is_first_login: true };
  const studentProfile = { email: account.email };
  const facultyAccount = { ...account };
  const facultyProfile = { email: account.email };
  let existingEmailTaken = false;
  let facultyEmailTaken = false;
  const deliveries = [];
  let sendFails = false;
  const query = async (sql, args) => {
    if (sql.startsWith('SELECT password_hash')) return [[{ ...(sql.includes('FROM faculty') ? facultyAccount : account) }]];
    if (sql.includes('SELECT id FROM users WHERE LOWER(email)')) return [existingEmailTaken ? [{ id: 99 }] : []];
    if (sql.includes('SELECT faculty_id FROM faculty WHERE LOWER(email)')) return [facultyEmailTaken ? [{ faculty_id: 'EC9999' }] : []];
    if (sql.startsWith('SELECT')) {
      const match = sql.includes('session_hash') ? row?.session_hash === args[0] : row?.username === args[0];
      return [match ? [{ ...row }] : []];
    }
    if (sql.startsWith('INSERT')) {
      const [username, source, session_hash, otp_hash, password_snapshot, user_json, expires_at, sent_at, window_start, sends] = args;
      row = { username, source, session_hash, otp_hash, password_snapshot, user_json, expires_at, sent_at, window_start, sends, attempts: 0, consumed: false, grant_hash: null };
    } else if (sql.includes('SET attempts')) row.attempts++;
    else if (sql.includes('SET grant_hash')) [row.grant_hash, row.grant_expires_at, row.otp_hash] = args;
    else if (sql.includes('SET consumed')) { row.consumed = true; row.grant_hash = null; }
    else if (sql.startsWith('UPDATE users SET email')) { account.email = args[0]; }
    else if (sql.startsWith('UPDATE student_profiles SET email')) { studentProfile.email = args[0]; }
    else if (sql.startsWith('UPDATE faculty SET email')) { facultyAccount.email = args[0]; }
    else if (sql.startsWith('UPDATE faculty_profiles SET registration_data')) { facultyProfile.email = args[0]; }
    else if (sql.startsWith('UPDATE users')) { account.password_hash = args[0]; account.is_first_login = false; }
    else if (sql.startsWith('UPDATE faculty')) { facultyAccount.password_hash = args[0]; facultyAccount.is_first_login = false; }
    else throw new Error(`Unhandled SQL: ${sql}`);
    return [{ affectedRows: 1 }];
  };
  const db = { query, getConnection: async () => ({
    query, beginTransaction: async () => { backup = structuredClone({ row, account, studentProfile, facultyAccount, facultyProfile }); },
    commit: async () => {}, rollback: async () => {
      row = backup.row; Object.assign(account, backup.account); Object.assign(studentProfile, backup.studentProfile); Object.assign(facultyAccount, backup.facultyAccount); Object.assign(facultyProfile, backup.facultyProfile);
    }, release() {},
  }) };
  const service = createFirstLoginService(db, async (email, otp, context) => {
    if (sendFails) throw Object.assign(new Error('SMTP failed'), { status: 503 });
    deliveries.push({ email, otp, context });
  }, () => time);
  const user = { id: 17, username: role === 'faculty' ? 'EC0001' : '4JK25EC010', role, name: 'Test Name', email: account.email };
  return { service, account, studentProfile, facultyAccount, facultyProfile, user, deliveries, row: () => row,
    setEmailTaken: (flag) => { existingEmailTaken = flag; },
    setFacultyEmailTaken: (flag) => { facultyEmailTaken = flag; },
    advance: ms => { time += ms; }, failSend: () => { sendFails = true; },
    start: () => service.start(user, source, account.password_hash) };
}

test('first login sends only to registered email and exposes neither OTP nor dashboard token', async () => {
  const f = await fixture();
  f.user.email = 'untrusted@example.com';
  const response = await f.start();
  assert.equal(f.deliveries[0].email, 'registered@example.com');
  assert.equal(f.deliveries[0].context.username, f.user.username);
  assert.match(f.deliveries[0].otp, /^\d{6}$/);
  assert.equal(response.token, undefined);
  assert.equal(response.otp, undefined);
  assert.equal(response.user, undefined);
  assert.equal(response.maskedEmail, 'r***@example.com');
  assert.equal(f.row().session_hash, hash(response.challengeToken));
  assert.notEqual(f.row().otp_hash, f.deliveries[0].otp);
  assert.equal(response.expiresIn, 300);
});

test('wrong attempts persist and five incorrect guesses lock the OTP', async () => {
  const f = await fixture(); const { challengeToken } = await f.start();
  const wrong = f.deliveries[0].otp === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) await assert.rejects(f.service.verify(challengeToken, wrong), /Incorrect OTP/);
  assert.equal(f.row().attempts, 5);
  await assert.rejects(f.service.verify(challengeToken, f.deliveries[0].otp), /Too many/);
});

test('expiry is enforced and resend invalidates both the previous code and challenge', async () => {
  const f = await fixture(); const first = await f.start();
  await assert.rejects(f.service.resend(first.challengeToken), /wait 60/);
  await assert.rejects(f.start(), /wait 60/);
  f.advance(300000);
  await assert.rejects(f.service.verify(first.challengeToken, f.deliveries[0].otp), /expired/);
  const second = await f.service.resend(first.challengeToken);
  await assert.rejects(f.service.verify(first.challengeToken, f.deliveries[0].otp), /expired/);
  assert.ok((await f.service.verify(second.challengeToken, f.deliveries[1].otp)).passwordToken);
});

test('password update requires a verified, unexpired one-time grant', async () => {
  const f = await fixture(); const { challengeToken } = await f.start();
  await assert.rejects(f.service.complete(challengeToken, 'a'.repeat(64), 'NewPassword123'), /expired/);
  const { passwordToken } = await f.service.verify(challengeToken, f.deliveries[0].otp);
  await assert.rejects(f.service.verify(challengeToken, f.deliveries[0].otp), /already used/);
  await assert.rejects(f.service.complete(challengeToken, passwordToken, 'short'), /8/);
  await assert.rejects(f.service.complete(challengeToken, passwordToken, 'Initial123'), /different/);
  const user = await f.service.complete(challengeToken, passwordToken, 'NewPassword123');
  assert.equal(user.isFirstLogin, false);
  assert.equal(f.account.is_first_login, false);
  assert.ok(await bcrypt.compare('NewPassword123', f.account.password_hash));
  await assert.rejects(f.service.complete(challengeToken, passwordToken, 'AnotherPass123'));
});

test('expired grant and credentials changed outside the flow cannot update a password', async () => {
  const f = await fixture(); const { challengeToken } = await f.start();
  const { passwordToken } = await f.service.verify(challengeToken, f.deliveries[0].otp);
  f.advance(300000);
  await assert.rejects(f.service.complete(challengeToken, passwordToken, 'NewPassword123'), /expired/);
  const g = await fixture(); const next = await g.start();
  const grant = await g.service.verify(next.challengeToken, g.deliveries[0].otp);
  g.account.password_hash = 'changed elsewhere';
  await assert.rejects(g.service.complete(next.challengeToken, grant.passwordToken, 'NewPassword123'), /expired/);
});

test('faculty password is synchronized in users and faculty tables', async () => {
  for (const source of ['users', 'faculty']) {
    const f = await fixture('faculty', source); const { challengeToken } = await f.start();
    const { passwordToken } = await f.service.verify(challengeToken, f.deliveries[0].otp);
    await f.service.complete(challengeToken, passwordToken, 'NewPassword123');
    assert.equal(f.account.password_hash, f.facultyAccount.password_hash);
    assert.equal(f.facultyAccount.is_first_login, false);
  }
});

test('SMTP failures roll back challenges; resend is limited to ten sends per hour', async () => {
  const f = await fixture(); f.failSend();
  await assert.rejects(f.start(), /SMTP failed/);
  assert.equal(f.row(), undefined);
  const g = await fixture(); let response = await g.start();
  for (let i = 1; i < 10; i++) { g.advance(60000); response = await g.service.resend(response.challengeToken); }
  g.advance(60000);
  await assert.rejects(g.service.resend(response.challengeToken), /limit reached/);
  assert.equal(g.deliveries.length, 10);
});

test('students can update their registered email during first login, persist it, and receive a fresh OTP', async () => {
  const f = await fixture('student');
  const first = await f.start();
  await assert.rejects(f.service.updateEmail(first.challengeToken, 'bad-email'), /valid email/);
  await assert.rejects(f.service.updateEmail(first.challengeToken, 'registered@example.com'), /different email/);
  f.setEmailTaken(true);
  await assert.rejects(f.service.updateEmail(first.challengeToken, 'taken@example.com'), /already registered/);
  f.setEmailTaken(false);

  const updated = await f.service.updateEmail(first.challengeToken, ' Corrected@Example.com ');
  assert.equal(f.account.email, 'corrected@example.com');
  assert.equal(f.studentProfile.email, 'corrected@example.com');
  assert.equal(updated.maskedEmail, 'c***@example.com');
  assert.match(updated.message, /Email updated successfully/);
  assert.equal(f.deliveries.length, 2);
  assert.equal(f.deliveries[1].email, 'corrected@example.com');
  await assert.rejects(f.service.verify(first.challengeToken, f.deliveries[0].otp), /expired/);
  const verified = await f.service.verify(updated.challengeToken, f.deliveries[1].otp);
  assert.ok(verified.passwordToken);
});

test('faculty can correct their first-login email and receive a fresh OTP', async () => {
  for (const source of ['users', 'faculty']) {
    const f = await fixture('faculty', source);
    const first = await f.start();
    f.setFacultyEmailTaken(true);
    await assert.rejects(f.service.updateEmail(first.challengeToken, 'taken@example.com'), /already registered/);
    f.setFacultyEmailTaken(false);

    const updated = await f.service.updateEmail(first.challengeToken, ' Corrected@Example.com ');
    assert.equal(f.account.email, 'corrected@example.com');
    assert.equal(f.facultyAccount.email, 'corrected@example.com');
    assert.equal(f.facultyProfile.email, 'corrected@example.com');
    assert.equal(updated.maskedEmail, 'c***@example.com');
    assert.equal(f.deliveries.at(-1).email, 'corrected@example.com');
    await assert.rejects(f.service.verify(first.challengeToken, f.deliveries[0].otp), /expired/);
    assert.ok((await f.service.verify(updated.challengeToken, f.deliveries.at(-1).otp)).passwordToken);
  }
});
