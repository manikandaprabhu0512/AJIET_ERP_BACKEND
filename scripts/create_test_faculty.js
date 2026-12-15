// Explicit testing utility. Dry-run by default; --apply inserts all five atomically.
require('dotenv').config({ quiet: true });
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const { prepareFacultyRegistration } = require('../src/services/facultyRegistration');
const { prepareExperience } = require('../src/services/facultyExperience');

async function main() {
  const db = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || 'root',
    database: process.env.DB_NAME || 'ajiet_erp', connectTimeout: 15000,
  });
  let inTransaction = false;
  try {
    const [[department]] = await db.query("SELECT dept_code, dept_name FROM departments WHERE dept_code = 'EC' LIMIT 1");
    if (!department) throw Error('EC department is not configured; nothing was created.');
    const emails = ['mr.unknown.f.a.d.e@gmail.com', ...[2, 3, 4, 5].map((n) => `ajiet.test.faculty${n}@example.test`)];
    const [userConflicts] = await db.query('SELECT username FROM users WHERE LOWER(email) IN (?)', [emails]);
    const [facultyConflicts] = await db.query('SELECT faculty_id FROM faculty WHERE LOWER(email) IN (?)', [emails]);
    if (userConflicts.length || facultyConflicts.length) throw Error('A requested test email already exists; nothing was created.');
    const [users] = await db.query("SELECT UPPER(username) AS identifier FROM users WHERE username LIKE 'EC9%'");
    const [faculty] = await db.query("SELECT UPPER(faculty_id) AS identifier FROM faculty WHERE faculty_id LIKE 'EC9%'");
    const [profiles] = await db.query("SELECT UPPER(faculty_id) AS identifier FROM faculty_profiles WHERE faculty_id LIKE 'EC9%'");
    const existing = [...users, ...faculty, ...profiles];
    const used = new Set(existing.map((row) => row.identifier));
    const ids = [];
    for (let n = 9001; n <= 9999 && ids.length < 5; n++) {
      const id = `EC${n}`;
      if (!used.has(id)) ids.push(id);
    }
    if (ids.length !== 5) throw Error('Not enough unused test IDs; nothing was created.');
    const accounts = ids.map((id, index) => {
      const data = {
        facultyId: id, title: 'Mr.', fullName: `Test Faculty ${String(index + 1).padStart(2, '0')}`,
        department: department.dept_name, designation: 'Assistant Professor',
        email: emails[index], mobile: '', testAccount: true,
        pgCourse: 'M.Tech in Electronics & Communication Engineering', pgStream: 'Engineering & Technology',
        ugCourse: 'B.E. in Electronics & Communication Engineering', declarationAccepted: true,
      };
      return { id, email: data.email, profile: { ...prepareFacultyRegistration(data), ...prepareExperience(data) } };
    });
    if (!process.argv.includes('--apply')) {
      console.log('Dry run: five new EC test faculty profiles. Run with --apply to create.');
      console.log(JSON.stringify(accounts.map(({ id, email }) => ({ id, email })), null, 2));
      return;
    }
    const hashes = await Promise.all(accounts.map(({ id }) => bcrypt.hash(id, 10)));
    await db.beginTransaction(); inTransaction = true;
    for (let index = 0; index < accounts.length; index++) {
      const { id, email, profile } = accounts[index];
      const hash = hashes[index];
      // Testing accounts intentionally skip the first-login email/mandatory-password flow.
      const [user] = await db.query(`INSERT INTO users (username, email, password_hash, role, is_first_login)
        VALUES (?, ?, ?, 'faculty', FALSE)`, [id, email, hash]);
      await db.query(`INSERT INTO faculty (faculty_id, name, dept_code, designation, email, mobile, password_hash, is_hod, is_first_login)
        VALUES (?, ?, ?, ?, ?, '', ?, FALSE, FALSE)`, [id, `${profile.title} ${profile.fullName}`, department.dept_code, profile.designation, email, hash]);
      await db.query(`INSERT INTO faculty_profiles (user_id, faculty_id, title, full_name, department, designation, registration_data, profile_photo_public_id, signature_public_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL)`, [user.insertId, id, profile.title, profile.fullName, profile.department, profile.designation, JSON.stringify(profile)]);
    }
    const [saved] = await db.query(`SELECT u.username, u.password_hash, u.is_first_login, f.password_hash AS faculty_hash,
      fp.faculty_id FROM users u JOIN faculty_profiles fp ON fp.user_id=u.id
      JOIN faculty f ON CONVERT(f.faculty_id USING utf8mb4) COLLATE utf8mb4_unicode_ci
        = CONVERT(fp.faculty_id USING utf8mb4) COLLATE utf8mb4_unicode_ci WHERE u.username IN (?)`, [ids]);
    if (saved.length !== 5) throw Error('Profile verification failed.');
    for (const row of saved) {
      if (row.is_first_login || !await bcrypt.compare(row.username, row.password_hash) || !await bcrypt.compare(row.username, row.faculty_hash)) {
        throw Error('Credential verification failed.');
      }
    }
    await db.commit(); inTransaction = false;
    console.log('Created and verified five test faculty accounts. Username and password both equal Faculty Institution ID.');
    console.log(JSON.stringify(accounts.map(({ id, email }) => ({ id, email })), null, 2));
  } finally {
    if (inTransaction) await db.rollback();
    await db.end();
  }
}

main().catch((error) => { console.error(error.code || error.message); process.exitCode = 1; });
