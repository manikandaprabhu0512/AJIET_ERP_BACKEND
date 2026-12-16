const bcrypt = require('bcryptjs');

const DEFAULT_ADMIN_USERNAME = 'admin';
const DEFAULT_ADMIN_EMAIL = 'admin@ajiet.edu.in';
const DEFAULT_ADMIN_PASSWORD = process.env.SUPERADMIN_DEFAULT_PASSWORD || 'admin123';

let seedPromise;

async function ensureDefaultSuperAdmin(db) {
  if (!seedPromise) {
    seedPromise = (async () => {
      const [existing] = await db.query(
        `SELECT id FROM users WHERE UPPER(username) = ? OR role = 'superadmin' LIMIT 1`,
        [DEFAULT_ADMIN_USERNAME.toUpperCase()],
      );
      if (existing.length > 0) return;

      const passwordHash = await bcrypt.hash(DEFAULT_ADMIN_PASSWORD, 10);
      await db.query(
        `INSERT IGNORE INTO users (username, email, password_hash, role, is_first_login)
         VALUES (?, ?, ?, 'superadmin', 0)`,
        [DEFAULT_ADMIN_USERNAME, DEFAULT_ADMIN_EMAIL, passwordHash],
      );
    })().catch((error) => {
      seedPromise = null;
      throw error;
    });
  }
  return seedPromise;
}

module.exports = { ensureDefaultSuperAdmin };
