// Restore the existing EC test account's profile; never reset either account's credentials.
const db = require('../src/config/db');

async function restore() {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [[faculty]] = await connection.query("SELECT name, mobile, is_hod, is_first_login FROM faculty WHERE faculty_id = 'HOD_EC' FOR UPDATE");
    if (!faculty?.is_hod || faculty.is_first_login) throw new Error('Expected an existing HOD_EC test account with first login already completed.');
    await connection.query("INSERT IGNORE INTO hod_profiles (faculty_id) VALUES ('HOD_EC')");
    const [[profile]] = await connection.query("SELECT full_name, completed_at FROM hod_profiles WHERE faculty_id = 'HOD_EC' FOR UPDATE");
    if (profile.completed_at || profile.full_name) {
      console.log('HOD_EC already has profile details; nothing was overwritten.');
    } else {
      const match = faculty.name.trim().match(/^(Dr\.?|Prof\.?|Mr\.?|Mrs\.?|Ms\.?)\s+(.+)$/i);
      const title = match ? `${match[1].replace('.', '').replace(/^./, c => c.toUpperCase())}.` : '';
      const name = (match ? match[2] : faculty.name).trim().toUpperCase();
      const rawMobile = String(faculty.mobile || '').replace(/[\s()-]/g, '');
      const country = rawMobile.startsWith('+91') ? '+91' : rawMobile.startsWith('+') ? '' : '+91';
      // Do not invent missing contact details for this pre-existing test account.
      const mobile = country && rawMobile.startsWith(country) ? rawMobile.slice(country.length) : rawMobile;
      await connection.query(`UPDATE hod_profiles SET title = ?, full_name = ?, mobile = ?, mobile_country_code = ?,
        completed_at = UTC_TIMESTAMP(), setup_token_hash = NULL, setup_expires_at = NULL WHERE faculty_id = 'HOD_EC'`,
      [title, name, mobile, country || '+91']);
      await connection.query("DELETE FROM first_login_challenges WHERE username = 'HOD_EC'");
      console.log('Existing HOD_EC test details restored. Its password and faculty record are unchanged.');
    }
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}

restore().catch(error => { console.error('EC test profile restore failed:', error.code || error.message); process.exitCode = 1; })
  .finally(() => db.end());
