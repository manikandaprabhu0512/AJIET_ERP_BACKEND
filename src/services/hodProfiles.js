const { getProfilePhotoUrl } = require('./registrationImages');

function createHodProfileService(db) {
  return {
    async prepareLogin(user) {
      const [[row]] = await db.query(`SELECT f.faculty_id, f.name AS faculty_name, f.email,
        f.dept_code, f.is_hod, f.is_first_login, d.dept_name,
        hp.title, hp.full_name, hp.mobile, hp.mobile_country_code,
        hp.profile_photo_public_id, hp.is_active
        FROM faculty f
        JOIN departments d ON d.dept_code = f.dept_code
        LEFT JOIN hod_profiles hp ON hp.faculty_id = f.faculty_id
        WHERE f.faculty_id = ?`, [user.username]);

      if (!row?.faculty_id || !row.is_hod || row.is_first_login || row.is_active === 0 || row.is_active === false) {
        throw Object.assign(new Error('Complete first-login verification with an active HOD account.'), { status: 403 });
      }

      return { user: {
        ...user,
        username: row.faculty_id,
        email: row.email,
        department: row.dept_name,
        deptCode: row.dept_code,
        deptName: row.dept_name,
        designation: user.designation || 'Head of Department',
        title: row.title || '',
        fullName: row.full_name || '',
        mobile: row.mobile || '',
        mobileCountryCode: row.mobile_country_code || '+91',
        name: row.full_name ? `${row.title || ''} ${row.full_name}`.trim() : row.faculty_name || user.name || row.faculty_id,
        profilePhotoUrl: getProfilePhotoUrl(row.profile_photo_public_id),
      } };
    },
  };
}

module.exports = { createHodProfileService };
