const db = require('../src/config/db');

async function migrate() {
  const [columns] = await db.query(
    'SHOW COLUMNS FROM student_profiles WHERE Field = ?', ['parent_contact_type']
  );
  if (!columns.length) {
    await db.query("ALTER TABLE student_profiles ADD COLUMN parent_contact_type VARCHAR(10) NOT NULL DEFAULT 'Parents'");
  }
  console.log('Student parent/guardian contact type is ready.');
}

migrate().catch((error) => {
  console.error('Parent/guardian migration failed:', error.message);
  process.exitCode = 1;
}).finally(() => db.end());
