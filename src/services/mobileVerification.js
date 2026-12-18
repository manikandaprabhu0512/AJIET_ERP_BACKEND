const crypto = require('node:crypto');
const { normalizeMobile, sendPhoneOtp } = require('./phoneOtp');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const error = (message, status = 400) => Object.assign(new Error(message), { status });
const schema = `CREATE TABLE IF NOT EXISTS mobile_otp_verifications (
 username VARCHAR(100) PRIMARY KEY, mobile VARCHAR(20) NOT NULL,
 is_mobile_verified BOOLEAN NOT NULL DEFAULT FALSE,
 otp_hash VARCHAR(64), expires_at BIGINT, sent_at BIGINT, attempts INT NOT NULL DEFAULT 0,
 window_start BIGINT, sends INT NOT NULL DEFAULT 0
)`;
function createMobileVerification(db, send = sendPhoneOtp, now = Date.now) {
 let ready;
 const ensure = () => ready || (ready = db.query(schema).catch(e => { ready = null; throw e; }));
 async function number(user, connection = db) {
  if (!['student', 'faculty'].includes(user.role)) throw error('Mobile verification is available for students and faculty only.', 403);
  const [rows] = await connection.query(user.role === 'student'
   ? 'SELECT mobile, mobile_country_code FROM student_profiles WHERE UPPER(usn) = ?'
   : 'SELECT mobile FROM faculty WHERE UPPER(faculty_id) = ? AND is_hod = FALSE', [user.username.toUpperCase()]);
  if (!rows.length) throw error('Registered mobile number not found.', 404);
  return normalizeMobile(rows[0].mobile, rows[0].mobile_country_code || '+91');
 }
 async function verified(user, mobile, connection = db) {
  await ensure();
  await connection.query(`INSERT INTO mobile_otp_verifications (username, mobile, is_mobile_verified) VALUES (?, ?, TRUE)
   ON DUPLICATE KEY UPDATE mobile=VALUES(mobile), is_mobile_verified=TRUE, otp_hash=NULL`, [user.username.toUpperCase(), mobile]);
 }
 async function status(user) {
  await ensure(); const mobile = await number(user);
  const [rows] = await db.query('SELECT is_mobile_verified, mobile, sent_at FROM mobile_otp_verifications WHERE username = ?', [user.username.toUpperCase()]);
  const row = rows[0];
  return { verified: Boolean(row?.is_mobile_verified && row.mobile === mobile), maskedMobile: '+91 ******' + mobile.slice(-4), resendAfter: Math.max(0, Math.ceil((Number(row?.sent_at || 0) + 60000 - now()) / 1000)) };
 }
 async function action(user, otp) {
  await ensure(); const connection = await db.getConnection();
  try {
   await connection.beginTransaction();
   const mobile = await number(user, connection), username = user.username.toUpperCase();
   await connection.query('INSERT IGNORE INTO mobile_otp_verifications (username, mobile) VALUES (?, ?)', [username, mobile]);
   const [[row]] = await connection.query('SELECT * FROM mobile_otp_verifications WHERE username = ? FOR UPDATE', [username]);
   if (otp === undefined) {
    if (now() - Number(row.sent_at || 0) < 60000) throw error('Please wait 60 seconds before resending.', 429);
    const same = now() - Number(row.window_start || 0) < 3600000;
    const sends = same ? Number(row.sends) + 1 : 1;
    if (sends > 10) throw error('OTP request limit reached. Please try again in an hour.', 429);
    const code = crypto.randomInt(1000, 10000).toString();
    await send(mobile, code);
    await connection.query(`UPDATE mobile_otp_verifications SET mobile=?, is_mobile_verified=FALSE, otp_hash=?, expires_at=?, sent_at=?, attempts=0, window_start=?, sends=? WHERE username=?`, [mobile, digest(username + ':' + code), now()+300000, now(), same ? row.window_start : now(), sends, username]);
   } else {
    if (row.mobile !== mobile || !row.otp_hash || Number(row.expires_at) <= now()) throw error('OTP expired. Please request a new code.');
    if (row.attempts >= 5) throw error('Too many incorrect attempts. Please request a new code.',429);
    if (typeof otp !== 'string' || !/^\d{4}$/.test(otp) || digest(username + ':' + otp) !== row.otp_hash) {
     await connection.query('UPDATE mobile_otp_verifications SET attempts=attempts+1 WHERE username=?',[username]);
     await connection.commit(); throw error('Incorrect mobile OTP. Please try again.');
    }
    await verified(user, mobile, connection);
   }
   await connection.commit(); return { verified: otp !== undefined, expiresIn: 300, resendAfter: 60, maskedMobile: '+91 ******'+mobile.slice(-4) };
  } catch(e) { await connection.rollback(); throw e; } finally { connection.release(); }
 }
 return { ensure, number, verified, status, send: user => action(user), verify: (user, otp) => action(user,otp) };
}
module.exports = { createMobileVerification, schema };
