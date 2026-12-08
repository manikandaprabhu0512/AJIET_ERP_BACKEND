const { randomBytes, createHash } = require('node:crypto');
const { getProfilePhotoUrl } = require('./registrationImages');
const digest = value => createHash('sha256').update(value).digest('hex');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const TITLES = ['Dr.', 'Prof.', 'Mr.', 'Mrs.', 'Ms.'];
const dialCodes = new Set(require('../data/countryDialCodes.json'));

function validateHodProfile(input, today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('Valid profile details are required.');
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const fullName = typeof input.fullName === 'string' ? input.fullName.trim().replace(/\s+/g, ' ').toUpperCase() : '';
  const mobile = typeof input.mobile === 'string' ? input.mobile.trim() : '';
  const mobileCountryCode = input.mobileCountryCode || '+91';
  const appointmentDate = input.appointmentDate || null;
  if (!TITLES.includes(title)) throw fail('Select your title.');
  if (fullName.length < 3 || fullName.length > 150 || !/\p{L}/u.test(fullName) || !/^[\p{L}\p{M} .'-]+$/u.test(fullName)) throw fail('Enter a valid full name (3-150 characters, letters, spaces, initials, apostrophes or hyphens).');
  if (!dialCodes.has(mobileCountryCode)) throw fail('Select a valid country calling code.');
  if (mobileCountryCode === '+91' ? !/^\d{10}$/.test(mobile) : !/^\d{6,15}$/.test(mobile) || mobileCountryCode.slice(1).length + mobile.length > 15) throw fail(mobileCountryCode === '+91' ? 'Indian phone numbers must contain 10 digits.' : 'Enter a valid number: at least 6 digits, up to 15 including the country code.');
  if (appointmentDate && (typeof appointmentDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(appointmentDate) || !Number.isFinite(Date.parse(appointmentDate)) || new Date(appointmentDate).toISOString().slice(0, 10) !== appointmentDate || appointmentDate > today)) throw fail('Enter a valid appointment date that is not in the future.');
  return { title, fullName, mobile, mobileCountryCode, appointmentDate };
}

function createHodProfileService(db, now = Date.now) {
  const select = `SELECT f.faculty_id, f.email, f.dept_code, f.is_hod, f.is_first_login,
    d.dept_name, hp.title, hp.full_name, hp.mobile, hp.mobile_country_code, hp.appointment_date, hp.profile_photo_public_id, hp.signature_public_id,
    hp.is_active, hp.completed_at, hp.setup_token_hash, hp.setup_expires_at
    FROM faculty f JOIN departments d ON d.dept_code = f.dept_code
    JOIN hod_profiles hp ON hp.faculty_id = f.faculty_id`;
  function check(row) {
    if (!row || !row.is_hod || !row.is_active || row.is_first_login) throw fail('Complete first-login verification with an active HOD account.', 403);
  }
  return {
    async prepareLogin(user) {
      // Existing HOD accounts can complete their profile without resetting their password.
      await db.query('INSERT IGNORE INTO hod_profiles (faculty_id) VALUES (?)', [user.username]);
      const [[row]] = await db.query(`${select} WHERE f.faculty_id = ?`, [user.username]);
      check(row);
      const profile = {
        username: row.faculty_id, email: row.email, department: row.dept_name,
        deptCode: row.dept_code, designation: 'Head of Department',
        title: row.title || '', fullName: row.full_name || '', mobile: row.mobile || '', mobileCountryCode: row.mobile_country_code || '+91',
      };
      if (row.completed_at) {
        return { user: { ...user, ...profile, name: `${row.title} ${row.full_name}`.trim(), deptName: row.dept_name, profilePhotoUrl: getProfilePhotoUrl(row.profile_photo_public_id) } };
      }
      const profileToken = randomBytes(32).toString('hex');
      await db.query('UPDATE hod_profiles SET setup_token_hash = ?, setup_expires_at = ? WHERE faculty_id = ? AND completed_at IS NULL AND is_active = TRUE', [digest(profileToken), now() + 30 * 60 * 1000, row.faculty_id]);
      return { requiresProfileCompletion: true, profileToken, profile };
    },
    async checkSetup(token, executor = db, lock = false) {
      if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw fail('Invalid profile setup session. Please log in again.', 401);
      const [[row]] = await executor.query(`${select} WHERE hp.setup_token_hash = ?${lock ? ' FOR UPDATE' : ''}`, [digest(token)]);
      check(row);
      if (row.completed_at || Number(row.setup_expires_at) <= now()) throw fail('Profile setup expired. Please log in with your new password to continue.', 401);
      return row;
    },
    async complete(token, details, photoId, signatureId = null) {
      const profile = validateHodProfile(details);
      const connection = await db.getConnection();
      try {
        await connection.beginTransaction();
        const row = await this.checkSetup(token, connection, true);
        await connection.query(`UPDATE hod_profiles SET title = ?, full_name = ?, mobile = ?, appointment_date = ?,
          profile_photo_public_id = ?, mobile_country_code = ?, signature_public_id = ?, completed_at = UTC_TIMESTAMP(), setup_token_hash = NULL, setup_expires_at = NULL WHERE faculty_id = ?`,
        [profile.title, profile.fullName, profile.mobile, profile.appointmentDate, photoId || null, profile.mobileCountryCode, signatureId, row.faculty_id]);
        await connection.query("UPDATE faculty SET name = ?, mobile = ?, designation = 'Head of Department' WHERE faculty_id = ? AND is_hod = TRUE", [`${profile.title} ${profile.fullName}`, `${profile.mobileCountryCode} ${profile.mobile}`, row.faculty_id]);
        await connection.commit();
        return { message: 'Profile completed successfully. Please log in with your new password.' };
      } catch (error) { await connection.rollback(); throw error; }
      finally { connection.release(); }
    },
  };
}
module.exports = { createHodProfileService, validateHodProfile, TITLES };
