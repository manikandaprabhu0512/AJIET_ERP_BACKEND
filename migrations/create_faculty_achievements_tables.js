const db = require('../src/config/db');

async function createFacultyAchievementsTables() {
  console.log('--- Creating Faculty Achievements Tables ---');

  // 1. Publications Table
  await db.query(`
    CREATE TABLE IF NOT EXISTS faculty_publications (
      id INT AUTO_INCREMENT PRIMARY KEY,
      faculty_id VARCHAR(50) NOT NULL,
      academic_year VARCHAR(20) NOT NULL DEFAULT '2026-27',
      author VARCHAR(255) NOT NULL,
      co_author VARCHAR(255) DEFAULT '',
      title_of_paper TEXT NOT NULL,
      journal_conference_name TEXT NOT NULL,
      national_or_international VARCHAR(50) DEFAULT 'International',
      publication_type VARCHAR(50) DEFAULT 'Journal',
      issn_isbn VARCHAR(100) DEFAULT '',
      doi_link VARCHAR(255) DEFAULT '',
      indexing VARCHAR(100) DEFAULT 'Scopus',
      q_factor VARCHAR(20) DEFAULT 'Q1',
      citations INT DEFAULT 0,
      is_starred_citation BOOLEAN DEFAULT FALSE,
      year INT DEFAULT NULL,
      publication_date DATE NULL,
      document_name VARCHAR(255) DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_fp_fac_year (faculty_id, academic_year)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  {
    const [pubDocCol] = await db.query(
      "SHOW COLUMNS FROM faculty_publications LIKE 'document_name'"
    );
    if (pubDocCol.length === 0) {
      await db.query(
        "ALTER TABLE faculty_publications ADD COLUMN document_name VARCHAR(255) DEFAULT '' AFTER year"
      );
      console.log('✅ Added document_name column to faculty_publications.');
    }
  }
  {
    const [dateColumn] = await db.query(
      "SHOW COLUMNS FROM faculty_publications LIKE 'publication_date'"
    );
    if (dateColumn.length === 0) {
      await db.query(
        'ALTER TABLE faculty_publications ADD COLUMN publication_date DATE NULL AFTER year'
      );
      console.log('Added publication_date column to faculty_publications.');
    }
  }
  console.log('✅ faculty_publications table ready.');

  // 2. Patents Table
  await db.query(`
    CREATE TABLE IF NOT EXISTS faculty_patents (
      id INT AUTO_INCREMENT PRIMARY KEY,
      faculty_id VARCHAR(50) NOT NULL,
      academic_year VARCHAR(20) NOT NULL DEFAULT '2026-27',
      applicant_name VARCHAR(255) NOT NULL,
      co_applicant_name VARCHAR(255) DEFAULT '',
      title TEXT NOT NULL,
      application_number VARCHAR(100) NOT NULL,
      filed_date VARCHAR(50) DEFAULT NULL,
      published_date VARCHAR(50) DEFAULT NULL,
      status VARCHAR(50) NOT NULL DEFAULT 'Published',
      patent_type VARCHAR(50) NOT NULL DEFAULT 'Utility',
      certificate_name VARCHAR(255) DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_fpat_fac_year (faculty_id, academic_year)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  console.log('✅ faculty_patents table ready.');

  // 3. Funding Table
  await db.query(`
    CREATE TABLE IF NOT EXISTS faculty_funding (
      id INT AUTO_INCREMENT PRIMARY KEY,
      faculty_id VARCHAR(50) NOT NULL,
      academic_year VARCHAR(20) NOT NULL DEFAULT '2026-27',
      submission_date VARCHAR(50) DEFAULT NULL,
      project_title TEXT NOT NULL,
      pi VARCHAR(255) NOT NULL,
      co_pi VARCHAR(255) DEFAULT '',
      agency VARCHAR(255) NOT NULL,
      fund_amount VARCHAR(50) NOT NULL,
      status VARCHAR(50) NOT NULL DEFAULT 'Submitted',
      document_name VARCHAR(255) DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_ffund_fac_year (faculty_id, academic_year)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  console.log('✅ faculty_funding table ready.');

  // 4. Research Guidance & Domains Table
  await db.query(`
    CREATE TABLE IF NOT EXISTS faculty_research (
      id INT AUTO_INCREMENT PRIMARY KEY,
      faculty_id VARCHAR(50) NOT NULL,
      academic_year VARCHAR(20) NOT NULL DEFAULT '2026-27',
      category VARCHAR(50) NOT NULL DEFAULT 'PhD Scholar',
      scholar_name VARCHAR(255) NOT NULL,
      usn VARCHAR(50) DEFAULT '',
      research_area TEXT NOT NULL,
      research_date VARCHAR(50) DEFAULT '',
      year VARCHAR(50) DEFAULT '',
      status VARCHAR(100) NOT NULL DEFAULT 'Course Work Completion',
      document_name VARCHAR(255) DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_fres_fac_year (faculty_id, academic_year)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  for (const [col, def] of [
    ['research_date', "VARCHAR(50) DEFAULT '' AFTER research_area"],
    ['document_name', "VARCHAR(255) DEFAULT '' AFTER status"]
  ]) {
    const [resCols] = await db.query(
      'SHOW COLUMNS FROM faculty_research LIKE ?',
      [col]
    );
    if (resCols.length === 0) {
      await db.query(`ALTER TABLE faculty_research ADD COLUMN ${col} ${def}`);
      console.log(`✅ Added ${col} column to faculty_research.`);
    }
  }
  console.log('✅ faculty_research table ready.');

  // 5. Awards Table
  await db.query(`
    CREATE TABLE IF NOT EXISTS faculty_awards (
      id INT AUTO_INCREMENT PRIMARY KEY,
      faculty_id VARCHAR(50) NOT NULL,
      academic_year VARCHAR(20) NOT NULL DEFAULT '2026-27',
      award_title TEXT NOT NULL,
      conferring_body VARCHAR(255) NOT NULL,
      description TEXT DEFAULT NULL,
      award_date VARCHAR(100) DEFAULT '',
      recognition_level VARCHAR(100) DEFAULT 'National',
      certificate_name VARCHAR(255) DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_fawd_fac_year (faculty_id, academic_year)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  console.log('✅ faculty_awards table ready.');

  // 6. Workshops Table
  await db.query(`
    CREATE TABLE IF NOT EXISTS faculty_workshops (
      id INT AUTO_INCREMENT PRIMARY KEY,
      faculty_id VARCHAR(50) NOT NULL,
      academic_year VARCHAR(20) NOT NULL DEFAULT '2026-27',
      workshop_title TEXT NOT NULL,
      role VARCHAR(100) NOT NULL DEFAULT 'Participant',
      organizing_institute VARCHAR(255) NOT NULL,
      from_date VARCHAR(50) DEFAULT '',
      to_date VARCHAR(50) DEFAULT '',
      total_days INT DEFAULT NULL,
      duration_dates VARCHAR(100) NOT NULL,
      audience VARCHAR(150) DEFAULT '',
      certificate_name VARCHAR(255) DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_fws_fac_year (faculty_id, academic_year)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  for (const [col, def] of [
    ['from_date', "VARCHAR(50) DEFAULT '' AFTER organizing_institute"],
    ['to_date', "VARCHAR(50) DEFAULT '' AFTER from_date"],
    ['total_days', 'INT DEFAULT NULL AFTER to_date']
  ]) {
    const [exists] = await db.query(`SHOW COLUMNS FROM faculty_workshops LIKE ?`, [col]);
    if (exists.length === 0) {
      await db.query(`ALTER TABLE faculty_workshops ADD COLUMN ${col} ${def}`);
      console.log(`✅ Added ${col} column to faculty_workshops.`);
    }
  }
  console.log('✅ faculty_workshops table ready.');

  // 7. FDP Table
  await db.query(`
    CREATE TABLE IF NOT EXISTS faculty_fdp (
      id INT AUTO_INCREMENT PRIMARY KEY,
      faculty_id VARCHAR(50) NOT NULL,
      academic_year VARCHAR(20) NOT NULL DEFAULT '2026-27',
      fdp_title TEXT NOT NULL,
      fdp_type VARCHAR(100) DEFAULT 'ATAL',
      organizing_institute VARCHAR(255) NOT NULL,
      from_date VARCHAR(50) DEFAULT '',
      to_date VARCHAR(50) DEFAULT '',
      total_days INT DEFAULT NULL,
      duration_dates VARCHAR(100) NOT NULL,
      status VARCHAR(100) NOT NULL DEFAULT 'Certified',
      certificate_name VARCHAR(255) DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_ffdp_fac_year (faculty_id, academic_year)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  for (const [col, def] of [
    ['from_date', "VARCHAR(50) DEFAULT '' AFTER organizing_institute"],
    ['to_date', "VARCHAR(50) DEFAULT '' AFTER from_date"],
    ['total_days', 'INT DEFAULT NULL AFTER to_date']
  ]) {
    const [exists] = await db.query(`SHOW COLUMNS FROM faculty_fdp LIKE ?`, [col]);
    if (exists.length === 0) {
      await db.query(`ALTER TABLE faculty_fdp ADD COLUMN ${col} ${def}`);
      console.log(`✅ Added ${col} column to faculty_fdp.`);
    }
  }
  console.log('✅ faculty_fdp table ready.');

  // 8. University Responsibility Table
  await db.query(`
    CREATE TABLE IF NOT EXISTS faculty_university_responsibilities (
      id INT AUTO_INCREMENT PRIMARY KEY,
      faculty_id VARCHAR(50) NOT NULL,
      academic_year VARCHAR(20) NOT NULL DEFAULT '2026',
      responsibility VARCHAR(255) NOT NULL,
      from_date VARCHAR(50) DEFAULT '',
      to_date VARCHAR(50) DEFAULT '',
      document_name VARCHAR(255) DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_fur_fac_year (faculty_id, academic_year)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  console.log('✅ faculty_university_responsibilities table ready.');

  console.log('🎉 All faculty achievement tables are ready (no static seed data inserted).');
  process.exit(0);
}

createFacultyAchievementsTables().catch((err) => {
  console.error('❌ Migration failed:', err);
  process.exit(1);
});
