const db = require('../src/config/db');
const { schema } = require('../src/services/mobileVerification');
(async () => {
 try {
  await db.query(schema);
  await db.query(`INSERT IGNORE INTO mobile_otp_verifications (username, mobile, is_mobile_verified)
    SELECT UPPER(usn), REPLACE(CONCAT(COALESCE(mobile_country_code, '+91'), mobile), ' ', ''), FALSE FROM student_profiles`);
  await db.query(`INSERT IGNORE INTO mobile_otp_verifications (username, mobile, is_mobile_verified)
    SELECT UPPER(faculty_id), REPLACE(mobile, ' ', ''), FALSE FROM faculty WHERE is_hod = FALSE`);
  console.log('Mobile verification schema ready. Existing accounts start unverified; existing verification records preserved.');
 } finally { await db.end(); }
})().catch(error => { console.error(error.code || error.message); process.exitCode = 1; });
