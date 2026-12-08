const db = require('../src/config/db');

async function migrate() {
  const [[column]] = await db.query("SHOW COLUMNS FROM curriculum_subjects WHERE Field = 'subject_number'");
  if (!column) throw new Error('Curriculum catalog must be configured first.');
  if (!column.Type.toLowerCase().startsWith('int')) {
    await db.query('ALTER TABLE curriculum_subjects MODIFY COLUMN subject_number INT UNSIGNED NOT NULL');
  }
  console.log('Manual subject codes are ready; existing codes and ordering are preserved.');
}

migrate().catch((error) => {
  console.error('Manual curriculum code migration failed:', error.message);
  process.exitCode = 1;
}).finally(() => db.end());
