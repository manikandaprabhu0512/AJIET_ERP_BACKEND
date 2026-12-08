const db = require('../src/config/db');
const fs = require('node:fs');
const path = require('node:path');

db.query(fs.readFileSync(path.join(__dirname, '../src/models/schema_faculty_timetables.sql'), 'utf8'))
  .then(() => console.log('Faculty timetable storage is ready.'))
  .catch((error) => { console.error('Timetable migration failed:', error.message); process.exitCode = 1; })
  .finally(() => db.end());
