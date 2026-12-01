const db = require('../src/config/db');

async function migrate() {
  for (const table of ['student_profiles', 'faculty_profiles']) {
    const columns = ['profile_photo_public_id', 'signature_public_id'];
    for (const column of columns) {
      const [rows] = await db.query(`SHOW COLUMNS FROM ${table} WHERE Field = ?`, [column]);
      if (rows.length > 0) continue;
      try {
        await db.query(`ALTER TABLE ${table} ADD COLUMN ${column} VARCHAR(255) DEFAULT NULL`);
      } catch (error) {
        if (error.code !== 'ER_DUP_FIELDNAME') throw error;
      }
    }
    console.log(`Registration image ID columns are ready on ${table}.`);
  }
}

migrate().catch((error) => {
  console.error('Registration image migration failed:', error.message);
  process.exitCode = 1;
}).finally(() => db.end());
