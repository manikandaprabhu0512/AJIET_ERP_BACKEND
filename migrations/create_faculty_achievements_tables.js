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
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_fp_fac_year (faculty_id, academic_year)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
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
      year VARCHAR(50) DEFAULT '',
      status VARCHAR(100) NOT NULL DEFAULT 'Active',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_fres_fac_year (faculty_id, academic_year)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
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
      duration_dates VARCHAR(100) NOT NULL,
      audience VARCHAR(150) DEFAULT '',
      certificate_name VARCHAR(255) DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_fws_fac_year (faculty_id, academic_year)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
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
      duration_dates VARCHAR(100) NOT NULL,
      status VARCHAR(100) NOT NULL DEFAULT 'Certified',
      certificate_name VARCHAR(255) DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_ffdp_fac_year (faculty_id, academic_year)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  console.log('✅ faculty_fdp table ready.');

  // Seed initial records if empty
  const [pubRows] = await db.query('SELECT COUNT(*) as count FROM faculty_publications');
  if (pubRows[0].count === 0) {
    console.log('Seeding initial publications...');
    const seedPubs = [
      ['DEFAULT', '2017-18', 'KKVG Shantharama Rai C', 'Chaitra B', 'A Survey on various Light weight Cryptographic Algorithms on FPGA', 'IOSR Journal of Electronics and Communication Engineering (IOSR-JECE), Vol. 12, Issue 1, pp. 01-08', 'International', 'Journal', 'e-ISSN 2278-2834', 'https://doi.org/10.9790/2834-1201010108', 'Google Scholar', 'Q2', 26, 1, 2017],
      ['DEFAULT', '2014-15', 'MK Prasanna', 'SC Rai', 'Image processing algorithms-a comprehensive study', 'International Journal of Advanced Computer Research, Vol. 4, Issue 2, pp. 532-538', 'International', 'Journal', 'ISSN 2249-7277', 'https://doi.org/10.19101/IJACR.2014.42001', 'Scopus', 'Q3', 18, 0, 2014],
      ['DEFAULT', '2013-14', 'S Namitha', 'R Shantharama', 'Fuzzy Logic Controller for the Speed Control of an IC engine using MATLAB/SIMULINK', 'International Journal of Recent Technology and Engineering (IJRTE), Vol. 2, Issue 2, pp. 45-50', 'International', 'Journal', 'ISSN 2277-3878', 'https://doi.org/10.35940/ijrte.B1234.052213', 'Scopus', 'Q3', 16, 0, 2013],
      ['DEFAULT', '2014-15', 'SR Priyadarshini', 'SC Rai', 'Design and Modeling and simulation of a PID Controller for Buck Boost and Cuk Converter', 'International Journal of Science and Research (IJSR), Vol. 3, Issue 5, pp. 1226-1229', 'International', 'Journal', 'ISSN 2319-7064', 'https://doi.org/10.21275/v3i5.1226', 'Google Scholar', 'Q3', 15, 1, 2014],
      ['DEFAULT', '2021-22', 'VG Kiran Kumar', 'C Shantharama Rai', 'Efficient implementation of cryptographic arithmetic primitives using reversible logic and vedic mathematics', 'Journal of The Institution of Engineers (India): Series B, Vol. 102, Issue 1, pp. 59-74', 'International', 'Journal', 'ISSN 2250-2106', 'https://doi.org/10.1007/s40031-020-00508-w', 'SCI', 'Q2', 11, 0, 2021],
      ['DEFAULT', '2025-26', 'Dr. Shantharama Rai C', 'Prof. Anitha Rao, Dr. Sudhir Prabhu', 'Deep Learning-Based Semantic Image Segmentation for Low-Power Autonomous UAV Edge Devices', 'IEEE Transactions on Industrial Informatics, Vol. 21, Issue 4, pp. 3201-3212', 'International', 'Journal', 'ISSN 1551-3203', 'https://doi.org/10.1109/TII.2025.3214567', 'Scopus', 'Q1', 42, 0, 2025],
      ['DEFAULT', '2024-25', 'Dr. Shantharama Rai C', 'Dr. K. V. Rajesh, Sneha Pai', 'Low-Power Reconfigurable VLSI Architecture for Real-Time Edge Signal Processing', 'Elsevier Microprocessors and Microsystems, Vol. 104, Article 104891', 'International', 'Journal', 'ISSN 0141-9331', 'https://doi.org/10.1016/j.micpro.2024.104891', 'SCI', 'Q2', 28, 0, 2024],
      ['DEFAULT', '2023-24', 'Dr. Shantharama Rai C', 'Prof. Mahesh Shetty', 'FPGA Implementation of Pipelined FFT Architecture for High-Throughput 5G Baseband Systems', 'Springer Wireless Personal Communications, Vol. 129, pp. 1145-1160', 'International', 'Journal', 'ISSN 0929-6212', 'https://doi.org/10.1007/s11277-023-10482-1', 'Scopus', 'Q2', 36, 0, 2023]
    ];
    for (const p of seedPubs) {
      await db.query(`
        INSERT INTO faculty_publications 
        (faculty_id, academic_year, author, co_author, title_of_paper, journal_conference_name, national_or_international, publication_type, issn_isbn, doi_link, indexing, q_factor, citations, is_starred_citation, year)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, p);
    }
    console.log('✅ Publications seeded.');
  }

  // Seed Patents if empty
  const [patRows] = await db.query('SELECT COUNT(*) as count FROM faculty_patents');
  if (patRows[0].count === 0) {
    console.log('Seeding initial patents...');
    const seedPatents = [
      ['DEFAULT', '2025-26', 'Dr. Ramesh Kumar', 'AJIET IoT Research Group, Prof. Anitha Rao', 'IoT-Enabled Smart Agricultural Soil Health Monitoring Sensor Unit', '202441012345 A', '2024-02-15', '2024-04-12', 'Published', 'Utility', 'Patent_Publication_202441012345.pdf'],
      ['DEFAULT', '2024-25', 'Dr. Ramesh Kumar', 'A J Institute of Engineering & Technology', 'Low-Power Reconfigurable Edge AI Processor for Aerial Surveillance Drones', '202341054321', '2023-08-20', '2024-01-10', 'Granted', 'Design', 'Patent_Grant_Certificate_489124.pdf'],
      ['DEFAULT', '2023-24', 'Dr. Ramesh Kumar', 'Dr. Sudhir Prabhu', 'AJIET Embedded IoT Firmware Architecture for Real-Time Edge Telemetry', 'SW-18492/2023', '2023-05-10', '2023-09-18', 'Granted', 'Copyright', 'Copyright_Registration_SW18492.pdf'],
      ['DEFAULT', '2024-25', 'A J Institute of Engineering & Technology', 'Dr. Ramesh Kumar (Brand Coordinator)', 'AJIET EduTech Smart Campus Management Logo & Device Mark', 'TM-5928104', '2024-01-05', '2024-06-22', 'Published', 'Trademark', 'Trademark_Journal_Ad_5928104.pdf']
    ];
    for (const pat of seedPatents) {
      await db.query(`
        INSERT INTO faculty_patents 
        (faculty_id, academic_year, applicant_name, co_applicant_name, title, application_number, filed_date, published_date, status, patent_type, certificate_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, pat);
    }
    console.log('✅ Patents seeded.');
  }

  // Seed Funding if empty
  const [fundRows] = await db.query('SELECT COUNT(*) as count FROM faculty_funding');
  if (fundRows[0].count === 0) {
    console.log('Seeding initial funding...');
    const seedFunding = [
      ['DEFAULT', '2023-24', '2023-02-18', 'IoT Based Coastal Environmental Quality Monitoring Network', 'Dr. Ramesh Kumar', 'Prof. Anitha Rao', 'Visvesvaraya Technological University', '250000', 'Granted', 'VTU_Sanction_Order.pdf'],
      ['DEFAULT', '2024-25', '2024-04-10', 'Modernization of Advanced Embedded DSP and VLSI Laboratory', 'Dr. Sudhir Prabhu', 'Dr. Ramesh Kumar', 'All India Council for Technical Education', '150000', 'Submitted', 'AICTE_MODROBS_Proposal.pdf']
    ];
    for (const f of seedFunding) {
      await db.query(`
        INSERT INTO faculty_funding
        (faculty_id, academic_year, submission_date, project_title, pi, co_pi, agency, fund_amount, status, document_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, f);
    }
    console.log('✅ Funding seeded.');
  }

  // Seed Research if empty
  const [resRows] = await db.query('SELECT COUNT(*) as count FROM faculty_research');
  if (resRows[0].count === 0) {
    console.log('Seeding initial research...');
    const seedResearch = [
      ['DEFAULT', '2022-23', 'PhD Scholar', 'Mrs. Priya Shenoy', '4JK22PE001', 'Deep Learning Architectures for Edge UAV Detection', '2022', 'Comprehensive Viva Completed'],
      ['DEFAULT', '2023-24', 'PhD Scholar', 'Mr. Karthik Hegde', '4JK23PE004', 'Ultra-Low Power Biosensors for Wearable Healthcare', '2023', 'Coursework Completed'],
      ['DEFAULT', '2024-25', 'Research Domain', 'Edge AI & Reconfigurable VLSI', '', 'Low-power CNN hardware acceleration and arithmetic optimization', '2024', 'Active'],
      ['DEFAULT', '2024-25', 'Research Domain', 'IoT Wireless Sensor Networks', '', 'Environmental telemetry and energy harvesting protocols', '2024', 'Active']
    ];
    for (const r of seedResearch) {
      await db.query(`
        INSERT INTO faculty_research
        (faculty_id, academic_year, category, scholar_name, usn, research_area, year, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, r);
    }
    console.log('✅ Research seeded.');
  }

  // Seed Awards if empty
  const [awdRows] = await db.query('SELECT COUNT(*) as count FROM faculty_awards');
  if (awdRows[0].count === 0) {
    console.log('Seeding initial awards...');
    const seedAwards = [
      ['DEFAULT', '2024-25', 'Best Faculty Researcher of the Year (2024)', 'AJ Institute of Engineering & Technology', 'Awarded for highest number of Q1/Q2 Scopus indexed articles in Dept of ECE.', '2024', 'Institutional', 'Best_Researcher_2024.pdf'],
      ['DEFAULT', '2024-25', 'Elevation to IEEE Senior Member (SMIEEE)', 'IEEE Board of Directors', 'Elevated in recognition of significant professional contributions in signal processing.', 'Nov 2024', 'International', 'IEEE_Senior_Member_Certificate.pdf'],
      ['DEFAULT', '2023-24', 'Best Conference Paper Presentation Award (ICSS-23)', 'International Conference on Smart Systems', 'Best paper for FPGA Implementation of FFT for 5G Wireless Communications.', 'Dec 2023', 'National', 'Best_Paper_ICSS23.pdf']
    ];
    for (const a of seedAwards) {
      await db.query(`
        INSERT INTO faculty_awards
        (faculty_id, academic_year, award_title, conferring_body, description, award_date, recognition_level, certificate_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, a);
    }
    console.log('✅ Awards seeded.');
  }

  // Seed Workshops if empty
  const [wsRows] = await db.query('SELECT COUNT(*) as count FROM faculty_workshops');
  if (wsRows[0].count === 0) {
    console.log('Seeding initial workshops...');
    const seedWorkshops = [
      ['DEFAULT', '2025-26', 'Hands-on Workshop on ARM Cortex Microcontrollers & RTOS for IoT', 'Resource Person', 'AJIET Robotics & IoT Club', '14-Mar-2026 (1 Day)', '90 UG Students', 'Workshop_Resource_Person_Cert.pdf'],
      ['DEFAULT', '2025-26', 'National Hands-on Workshop on LabVIEW and Real-Time FPGA Systems', 'Participant', 'NITK Surathkal', '18-20 Jan 2026 (3 Days)', 'Faculty & Scholars', 'NITK_Workshop_Cert.pdf'],
      ['DEFAULT', '2025-26', 'IPR & Patent Drafting for Engineering Innovations', 'Keynote Speaker', 'AJIET IPR Cell', '08-Nov-2025 (1 Day)', '120 Faculty Members', 'IPR_Speaker_Certificate.pdf'],
      ['DEFAULT', '2024-25', 'High-Frequency 5G Antenna Simulation using Ansys HFSS', 'Participant', 'Entuple Technologies Bangalore', '22-24 Aug 2024 (3 Days)', 'Research Scholars', 'Ansys_Simulation_Cert.pdf']
    ];
    for (const w of seedWorkshops) {
      await db.query(`
        INSERT INTO faculty_workshops
        (faculty_id, academic_year, workshop_title, role, organizing_institute, duration_dates, audience, certificate_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, w);
    }
    console.log('✅ Workshops seeded.');
  }

  // Seed FDP if empty
  const [fdpRows] = await db.query('SELECT COUNT(*) as count FROM faculty_fdp');
  if (fdpRows[0].count === 0) {
    console.log('Seeding initial FDPs...');
    const seedFdp = [
      ['DEFAULT', '2025-26', '5-Day National Faculty Development Program on "AI & Machine Learning in Signal Processing"', 'IEEE / AJIET', 'Department of ECE, AJIET', '22-26 Jul 2026 (5 Days)', 'Completed', 'FDP_Coordinator_Cert.pdf'],
      ['DEFAULT', '2025-26', 'AICTE Training and Learning (ATAL) Academy FDP on "Emerging Semiconductor Devices & VLSI"', 'ATAL Academy', 'BMS College of Engineering, Bengaluru', '04-08 Dec 2025 (5 Days)', 'Distinction (94%) ✓', 'ATAL_Certificate_94.pdf'],
      ['DEFAULT', '2025-26', 'NPTEL-AICTE FDP on "Digital VLSI System Design" (12 Weeks)', 'MHRD / NPTEL', 'IIT Madras', 'Jul - Oct 2025 (12 Weeks)', 'Elite + Silver Medal ✓', 'NPTEL_Elite_Silver.pdf'],
      ['DEFAULT', '2024-25', 'FDP on "Pedagogical Innovations in Outcome-Based Education (OBE)"', 'Internal Quality (IQAC)', 'AJIET Campus', '10-14 Feb 2025 (5 Days)', 'Certified ✓', 'OBE_Faculty_Certificate.pdf']
    ];
    for (const f of seedFdp) {
      await db.query(`
        INSERT INTO faculty_fdp
        (faculty_id, academic_year, fdp_title, fdp_type, organizing_institute, duration_dates, status, certificate_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, f);
    }
    console.log('✅ FDP seeded.');
  }

  console.log('🎉 All faculty achievement tables and seed data created successfully!');
  process.exit(0);
}

createFacultyAchievementsTables().catch((err) => {
  console.error('❌ Migration failed:', err);
  process.exit(1);
});
