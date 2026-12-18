const ensuredDbs = new WeakMap();

async function ensureFacultyEventsTable(db) {
  if (!db || typeof db.query !== 'function') return;
  const cached = ensuredDbs.get(db);
  if (cached) return cached;

  const promise = (async () => {
    await db.query(`
      CREATE TABLE IF NOT EXISTS faculty_events (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        faculty_id VARCHAR(50) NOT NULL,
        faculty_name VARCHAR(255) NOT NULL DEFAULT '',
        faculty_department VARCHAR(255) NOT NULL DEFAULT '',
        academic_year VARCHAR(20) NOT NULL DEFAULT '2026-27',
        category VARCHAR(100) NOT NULL DEFAULT 'Others',
        title VARCHAR(255) NOT NULL,
        program_date VARCHAR(50) NOT NULL DEFAULT '',
        from_date VARCHAR(50) NOT NULL DEFAULT '',
        to_date VARCHAR(50) NOT NULL DEFAULT '',
        total_days INT UNSIGNED NOT NULL DEFAULT 1,
        resource_person_details TEXT,
        organizing_department VARCHAR(255) NOT NULL DEFAULT '',
        associated_department VARCHAR(255) NOT NULL DEFAULT '',
        student_count INT UNSIGNED NOT NULL DEFAULT 0,
        faculty_count INT UNSIGNED NOT NULL DEFAULT 0,
        external_participant_count INT UNSIGNED NOT NULL DEFAULT 0,
        total_participants INT UNSIGNED NOT NULL DEFAULT 0,
        po_mapping VARCHAR(255) NOT NULL DEFAULT '',
        coordinators VARCHAR(500) NOT NULL DEFAULT '',
        expenditure VARCHAR(100) NOT NULL DEFAULT '',
        social_media_link VARCHAR(500) NOT NULL DEFAULT '',
        report_file_name VARCHAR(255) NOT NULL DEFAULT '',
        report_file_key VARCHAR(255) NOT NULL DEFAULT '',
        status VARCHAR(50) NOT NULL DEFAULT 'Completed',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_faculty_events_faculty (faculty_id, created_at),
        INDEX idx_faculty_events_dept (organizing_department, academic_year)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    const colsResult = await db.query('SHOW COLUMNS FROM faculty_events');
    const cols = Array.isArray(colsResult) ? colsResult[0] : [];
    const existingCols = new Set((Array.isArray(cols) ? cols : []).map((c) => c.Field));
    if (existingCols.size > 0) {
      if (!existingCols.has('from_date')) {
        await db.query("ALTER TABLE faculty_events ADD COLUMN from_date VARCHAR(50) NOT NULL DEFAULT '' AFTER program_date");
      }
      if (!existingCols.has('to_date')) {
        await db.query("ALTER TABLE faculty_events ADD COLUMN to_date VARCHAR(50) NOT NULL DEFAULT '' AFTER from_date");
      }
      if (!existingCols.has('total_days')) {
        await db.query("ALTER TABLE faculty_events ADD COLUMN total_days INT UNSIGNED NOT NULL DEFAULT 1 AFTER to_date");
      }
    }
  })().catch((err) => {
    ensuredDbs.delete(db);
    throw err;
  });

  ensuredDbs.set(db, promise);
  return promise;
}

module.exports = { ensureFacultyEventsTable };
