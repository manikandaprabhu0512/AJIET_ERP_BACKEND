const db = require('../src/config/db');

// Usage: node migrations/migrate_faculty_login_id.js ABCDEF1233 EC0001
// Also repairs a rename already applied to the faculty table alone.
async function migrate(oldId, newId) {
  if (!oldId || !/^[A-Z]{2}\d{4}$/.test(newId || '') || oldId === newId) {
    throw new Error('Provide the old faculty ID and a different new ID such as EC0001.');
  }
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [faculty] = await connection.query('SELECT faculty_id, email FROM faculty WHERE faculty_id IN (?, ?) FOR UPDATE', [oldId, newId]);
    const [users] = await connection.query('SELECT id, username, email, role FROM users WHERE username IN (?, ?) FOR UPDATE', [oldId, newId]);
    const [profiles] = await connection.query('SELECT user_id, faculty_id FROM faculty_profiles WHERE faculty_id IN (?, ?) FOR UPDATE', [oldId, newId]);
    if (faculty.length !== 1 || users.length !== 1 || profiles.length !== 1) {
      throw new Error('Expected exactly one matching faculty, login account, and profile; no records changed.');
    }
    const normalizeEmail = (value) => String(value || '').trim().toLowerCase();
    if (users[0].role !== 'faculty' || users[0].id !== profiles[0].user_id || !normalizeEmail(users[0].email) || normalizeEmail(users[0].email) !== normalizeEmail(faculty[0].email)) {
      throw new Error('Faculty identity checks failed; no records changed.');
    }
    if (faculty[0].faculty_id !== newId) {
      await connection.query('UPDATE faculty SET faculty_id = ? WHERE faculty_id = ?', [newId, oldId]);
    }
    await connection.query('UPDATE users SET username = ? WHERE id = ?', [newId, users[0].id]);
    await connection.query(
      "UPDATE faculty_profiles SET faculty_id = ?, registration_data = JSON_SET(registration_data, '$.facultyId', ?) WHERE user_id = ?",
      [newId, newId, users[0].id]
    );
    await connection.commit();
    console.log(`Faculty login and profile synchronized to ${newId}. Log out and log in again.`);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

const [oldId, newId] = process.argv.slice(2).map((id) => id.trim().toUpperCase());
migrate(oldId, newId).catch((error) => {
  console.error('Faculty ID migration failed:', error.message);
  process.exitCode = 1;
}).finally(() => db.end());
