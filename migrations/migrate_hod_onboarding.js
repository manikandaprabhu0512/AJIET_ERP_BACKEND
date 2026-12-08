const bcrypt = require('bcryptjs');
const db = require('../src/config/db');
const { HOD_ACCOUNTS } = require('../src/services/hodAccounts');

async function migrate() {
  await db.query(`CREATE TABLE IF NOT EXISTS hod_profiles (
    faculty_id VARCHAR(20) NOT NULL PRIMARY KEY,
    title VARCHAR(20) NOT NULL DEFAULT '',
    full_name VARCHAR(150) NOT NULL DEFAULT '',
    mobile VARCHAR(20) NOT NULL DEFAULT '',
    mobile_country_code VARCHAR(10) NOT NULL DEFAULT '+91',
    appointment_date DATE NULL,
    profile_photo_public_id VARCHAR(255) NULL,
    signature_public_id VARCHAR(255) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    completed_at DATETIME NULL,
    setup_token_hash CHAR(64) NULL,
    setup_expires_at BIGINT NULL,
    CONSTRAINT fk_hod_profile_faculty FOREIGN KEY (faculty_id) REFERENCES faculty(faculty_id)
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

  const connection = await db.getConnection();
  let created = 0;
  try {
    await connection.beginTransaction();
    // A dedicated department prevents the dummy account accessing real records.
    await connection.query("INSERT INTO departments (dept_code, dept_name) VALUES ('TEST', 'ERP Testing Department') ON DUPLICATE KEY UPDATE dept_code = VALUES(dept_code)");
    for (const { username, email, deptCode } of HOD_ACCOUNTS) {
      const [[department]] = await connection.query('SELECT dept_name FROM departments WHERE dept_code = ?', [deptCode]);
      if (!department) throw new Error(`Missing department mapping for ${username}.`);
      const [users] = await connection.query('SELECT id FROM users WHERE UPPER(username) = ?', [username]);
      if (users.length) throw new Error(`${username} already exists in users. Resolve the conflicting login before seeding.`);
      const [[existing]] = await connection.query('SELECT is_hod, dept_code, email FROM faculty WHERE UPPER(faculty_id) = ? FOR UPDATE', [username]);
      if (existing) {
        if (!existing.is_hod || existing.dept_code !== deptCode || existing.email.toLowerCase() !== email) throw new Error(`Existing account ${username} has conflicting details; it was not overwritten.`);
      } else {
        await connection.query(`INSERT INTO faculty (faculty_id, name, dept_code, designation, email, password_hash, is_hod, is_first_login)
          VALUES (?, ?, ?, 'Head of Department', ?, ?, TRUE, TRUE)`,
        [username, `HOD - ${department.dept_name}`, deptCode, email, await bcrypt.hash(username, 10)]);
        created++;
      }
      // Never reset a password or completed profile when the migration is rerun.
      await connection.query('INSERT IGNORE INTO hod_profiles (faculty_id) VALUES (?)', [username]);
    }
    await connection.commit();
    console.log(`HOD onboarding is ready: ${created} accounts created; ${HOD_ACCOUNTS.length - created} existing accounts preserved.`);
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}

migrate().catch(error => { console.error('HOD onboarding migration failed:', error.code || error.message); process.exitCode = 1; })
  .finally(() => db.end());
