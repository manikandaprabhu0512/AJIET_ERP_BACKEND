const db = require('../src/config/db');

async function migrate() {
  for (const table of ['student_profiles', 'faculty_profiles']) {
    const [columns] = await db.query(`SHOW COLUMNS FROM ${table}`);
    const existing = new Set(columns.map(({ Field }) => Field));
    const missing = ['profile_photo_public_id', 'signature_public_id'].filter((column) => !existing.has(column));
    if (missing.length) {
      const definitions = missing.map((column) => `ADD COLUMN ${column} VARCHAR(255) DEFAULT NULL`);
      await db.query(`ALTER TABLE ${table} ${definitions.join(', ')}`);
    }
    console.log(`Registration image ID columns are ready on ${table}.`);
  }
}

migrate().catch((error) => {
  console.error('Registration image migration failed:', error.message);
  process.exitCode = 1;
}).finally(() => db.end());
