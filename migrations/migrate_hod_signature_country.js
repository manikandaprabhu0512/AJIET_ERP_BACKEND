const db = require('../src/config/db');

(async () => {
  const [columns] = await db.query('SHOW COLUMNS FROM hod_profiles');
  const names = new Set(columns.map(c => c.Field));
  if (!names.has('mobile_country_code')) await db.query("ALTER TABLE hod_profiles ADD COLUMN mobile_country_code VARCHAR(10) NOT NULL DEFAULT '+91'");
  if (!names.has('signature_public_id')) await db.query('ALTER TABLE hod_profiles ADD COLUMN signature_public_id VARCHAR(255) NULL');
  console.log('HOD country code and signature storage are ready.');
})().catch(error => { console.error('HOD profile migration failed:', error.code || error.message); process.exitCode = 1; })
  .finally(() => db.end());
