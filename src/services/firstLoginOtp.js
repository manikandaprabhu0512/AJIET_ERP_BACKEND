const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');

const TTL = 5 * 60 * 1000;
const COOLDOWN = 60 * 1000;
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const otpHash = (session, otp) => hash(`${session}:${otp}`);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const maskEmail = email => email.replace(/^(.)(.*)(@.*)$/, '$1***$3');
const parseUser = row => typeof row.user_json === 'string' ? JSON.parse(row.user_json) : row.user_json;

function createFirstLoginService(db, sendMail, now = Date.now) {
  async function transaction(fn) {
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();
      const result = await fn(connection);
      await connection.commit();
      return result;
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }
  async function lockAccount(connection, source, username) {
    const sql = source === 'users'
      ? 'SELECT password_hash, is_first_login, email FROM users WHERE UPPER(username) = ? FOR UPDATE'
      : 'SELECT password_hash, is_first_login, email FROM faculty WHERE UPPER(faculty_id) = ? FOR UPDATE';
    const [rows] = await connection.query(sql, [username]);
    if (!rows.length || !rows[0].is_first_login) throw fail('First login is no longer pending. Please log in again.', 401);
    return rows[0];
  }
  async function lockedSession(connection, token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw fail('Invalid verification session. Please log in again.', 401);
    const [rows] = await connection.query('SELECT * FROM first_login_challenges WHERE session_hash = ? FOR UPDATE', [hash(token)]);
    if (!rows.length || rows[0].consumed) throw fail('Verification session expired. Please log in again.', 401);
    return rows[0];
  }
  async function issue(connection, user, source, passwordSnapshot, previous, { skipCooldown = false } = {}) {
    const time = now();
    if (!skipCooldown && previous && time - Number(previous.sent_at) < COOLDOWN) throw fail('Please wait 60 seconds before requesting another OTP.', 429);
    const sameWindow = previous && time - Number(previous.window_start) < 3600000;
    const sends = sameWindow ? Number(previous.sends) + 1 : 1;
    if (sends > 10) throw fail('OTP request limit reached. Please try again in an hour.', 429);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email || '')) throw fail('No valid registered email is available. Please contact the administrator.', 400);
    const challengeToken = crypto.randomBytes(32).toString('hex');
    const otp = crypto.randomInt(0, 1000000).toString().padStart(6, '0');
    await sendMail(user.email, otp, { username: user.username });
    await connection.query(`INSERT INTO first_login_challenges
      (username, source, session_hash, otp_hash, password_snapshot, user_json, expires_at, sent_at, attempts, window_start, sends, grant_hash, grant_expires_at, consumed)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL, NULL, FALSE)
      ON DUPLICATE KEY UPDATE source=VALUES(source), session_hash=VALUES(session_hash), otp_hash=VALUES(otp_hash),
      password_snapshot=VALUES(password_snapshot), user_json=VALUES(user_json), expires_at=VALUES(expires_at),
      sent_at=VALUES(sent_at), attempts=0, window_start=VALUES(window_start), sends=VALUES(sends), grant_hash=NULL, grant_expires_at=NULL, consumed=FALSE`,
    [user.username, source, hash(challengeToken), otpHash(challengeToken, otp), passwordSnapshot, JSON.stringify(user), time + TTL, time, sameWindow ? previous.window_start : time, sends]);
    return { requiresFirstTimeFlow: true, role: user.role, challengeToken, maskedEmail: maskEmail(user.email), expiresIn: TTL / 1000, resendAfter: COOLDOWN / 1000 };
  }
  return {
    async start(user, source, passwordSnapshot) {
      return transaction(async connection => {
        const account = await lockAccount(connection, source, user.username);
        if (account.password_hash !== passwordSnapshot) throw fail('Credentials changed. Please log in again.', 401);
        const [rows] = await connection.query('SELECT * FROM first_login_challenges WHERE username = ? FOR UPDATE', [user.username]);
        return issue(connection, { ...user, email: account.email }, source, passwordSnapshot, rows[0]);
      });
    },
    async resend(token) {
      // Lock the account before its challenge, matching the login/password lock order.
      const [rows] = await db.query('SELECT username, source FROM first_login_challenges WHERE session_hash = ?', [hash(String(token))]);
      if (!rows.length) throw fail('Verification session expired. Please log in again.', 401);
      return transaction(async connection => {
        const account = await lockAccount(connection, rows[0].source, rows[0].username);
        const row = await lockedSession(connection, token);
        if (now() - Number(row.sent_at) > 30 * 60 * 1000 || row.grant_hash || account.password_hash !== row.password_snapshot) throw fail('Please log in again to request an OTP.', 401);
        return issue(connection, { ...parseUser(row), email: account.email }, row.source, row.password_snapshot, row);
      });
    },
    async updateEmail(token, nextEmail) {
      const cleanEmail = typeof nextEmail === 'string' ? nextEmail.trim().toLowerCase() : '';
      if (!cleanEmail || cleanEmail.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        throw fail('Please enter a valid email address.', 400);
      }
      const [rows] = await db.query('SELECT username, source FROM first_login_challenges WHERE session_hash = ?', [hash(String(token))]);
      if (!rows.length) throw fail('Verification session expired. Please log in again.', 401);
      return transaction(async connection => {
        const account = await lockAccount(connection, rows[0].source, rows[0].username);
        const row = await lockedSession(connection, token);
        const user = parseUser(row);
        if (!['student', 'faculty'].includes(user.role)) {
          throw fail('Email update during OTP verification is available for student and faculty accounts only.', 403);
        }
        if (now() - Number(row.sent_at) > 30 * 60 * 1000 || row.grant_hash || account.password_hash !== row.password_snapshot) {
          throw fail('Please log in again to update your email.', 401);
        }
        if (String(account.email || '').trim().toLowerCase() === cleanEmail) {
          throw fail('Please enter a different email address.', 400);
        }
        const [duplicateRows] = await connection.query(
          'SELECT id FROM users WHERE LOWER(email) = ? AND UPPER(username) <> ? LIMIT 1',
          [cleanEmail, row.username],
        );
        if (duplicateRows.length > 0) {
          throw fail('This email address is already registered with another account.', 409);
        }
        if (user.role === 'faculty') {
          const [facultyDuplicates] = await connection.query(
            'SELECT faculty_id FROM faculty WHERE LOWER(email) = ? AND UPPER(faculty_id) <> ? LIMIT 1',
            [cleanEmail, row.username],
          );
          if (facultyDuplicates.length > 0) {
            throw fail('This email address is already registered with another account.', 409);
          }
        }
        const challenge = await issue(
          connection,
          { ...user, email: cleanEmail },
          row.source,
          row.password_snapshot,
          row,
          { skipCooldown: true },
        );
        await connection.query(
          'UPDATE users SET email = ? WHERE UPPER(username) = ? AND role = ?',
          [cleanEmail, row.username, user.role],
        );
        if (user.role === 'student') {
          await connection.query(
            'UPDATE student_profiles SET email = ? WHERE UPPER(usn) = ?',
            [cleanEmail, row.username],
          );
        } else {
          await connection.query(
            'UPDATE faculty SET email = ? WHERE UPPER(faculty_id) = ? AND is_hod = FALSE',
            [cleanEmail, row.username],
          );
          await connection.query(
            "UPDATE faculty_profiles SET registration_data = JSON_SET(registration_data, '$.email', ?) WHERE UPPER(faculty_id) = ?",
            [cleanEmail, row.username],
          );
        }
        return {
          ...challenge,
          message: 'Email updated successfully. A new OTP has been sent to your email.',
        };
      });
    },
    async verify(token, otp) {
      // Commit failed attempts too; a rollback would allow unlimited guesses.
      const result = await transaction(async connection => {
        const row = await lockedSession(connection, token);
        if (row.grant_hash || Number(row.expires_at) <= now()) return { error: fail('OTP expired or already used. Please request a new code.') };
        if (row.attempts >= 5) return { error: fail('Too many incorrect attempts. Please request a new OTP.', 429) };
        const valid = typeof otp === 'string' && /^\d{6}$/.test(otp) && crypto.timingSafeEqual(Buffer.from(row.otp_hash), Buffer.from(otpHash(token, otp)));
        if (!valid) {
          await connection.query('UPDATE first_login_challenges SET attempts = attempts + 1 WHERE username = ?', [row.username]);
          return { error: fail('Incorrect OTP. Please check your email and try again.') };
        }
        const passwordToken = crypto.randomBytes(32).toString('hex');
        await connection.query('UPDATE first_login_challenges SET grant_hash = ?, grant_expires_at = ?, otp_hash = ? WHERE username = ?', [hash(passwordToken), now() + TTL, hash(crypto.randomBytes(32)), row.username]);
        return { passwordToken };
      });
      if (result.error) throw result.error;
      return result;
    },
    async complete(token, passwordToken, newPassword) {
      if (typeof newPassword !== 'string' || newPassword.trim().length < 8 || Buffer.byteLength(newPassword) > 72) throw fail('Password must contain at least 8 characters and fit within 72 bytes.');
      if (typeof passwordToken !== 'string' || !/^[a-f0-9]{64}$/.test(passwordToken)) throw fail('Verify your email before changing your password.', 401);
      const [rows] = await db.query('SELECT username, source FROM first_login_challenges WHERE session_hash = ?', [hash(String(token))]);
      if (!rows.length) throw fail('Verification session expired. Please log in again.', 401);
      const passwordHash = await bcrypt.hash(newPassword, 10);
      return transaction(async connection => {
        const account = await lockAccount(connection, rows[0].source, rows[0].username);
        const row = await lockedSession(connection, token);
        if (!row.grant_hash || row.grant_hash !== hash(passwordToken) || Number(row.grant_expires_at) <= now() || account.password_hash !== row.password_snapshot) throw fail('Password verification expired. Please log in again.', 401);
        if (newPassword.toUpperCase() === row.username.toUpperCase() || await bcrypt.compare(newPassword, account.password_hash)) throw fail('Choose a password different from your initial password and ID.');
        const user = { ...parseUser(row), isFirstLogin: false };
        await connection.query('UPDATE users SET password_hash = ?, is_first_login = FALSE WHERE UPPER(username) = ? AND role = ?', [passwordHash, row.username, user.role]);
        if (['faculty', 'hod'].includes(user.role)) await connection.query('UPDATE faculty SET password_hash = ?, is_first_login = FALSE WHERE UPPER(faculty_id) = ? AND is_hod = ?', [passwordHash, row.username, user.role === 'hod']);
        await connection.query('UPDATE first_login_challenges SET consumed = TRUE, grant_hash = NULL WHERE username = ?', [row.username]);
        return user;
      });
    },
  };
}

module.exports = { createFirstLoginService, hash, otpHash };
