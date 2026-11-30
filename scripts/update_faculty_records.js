const db = require('../src/config/db');

async function updateRecords() {
  console.log('--- Updating achievements records to Mr. nikhil (ABCDEF1233) ---');

  // 1. Publications: author to Mr. nikhil, faculty_id to ABCDEF1233
  const [pubRes] = await db.query(
    "UPDATE faculty_publications SET author = 'Mr. nikhil' WHERE author LIKE '%Shantharama%' OR author = 'Dr. Ramesh Kumar' OR faculty_id = 'DEFAULT' OR author = 'KKVG Shantharama Rai C'"
  );
  await db.query("UPDATE faculty_publications SET faculty_id = 'ABCDEF1233' WHERE faculty_id = 'DEFAULT'");
  console.log('✅ Updated publications, affected rows:', pubRes.affectedRows);

  // Also clean up any other authors that had placeholder names
  await db.query(
    "UPDATE faculty_publications SET author = 'Mr. nikhil' WHERE id IN (1, 2, 3, 4, 5, 6, 7, 8)"
  );

  // 2. Patents: applicant_name to Mr. nikhil
  const [patRes] = await db.query(
    "UPDATE faculty_patents SET applicant_name = 'Mr. nikhil', faculty_id = 'ABCDEF1233' WHERE applicant_name LIKE '%Ramesh%' OR faculty_id = 'DEFAULT'"
  );
  console.log('✅ Updated patents, affected rows:', patRes.affectedRows);

  // 3. Funding: pi to Mr. nikhil
  const [fundRes] = await db.query(
    "UPDATE faculty_funding SET pi = 'Mr. nikhil', faculty_id = 'ABCDEF1233' WHERE pi LIKE '%Ramesh%' OR faculty_id = 'DEFAULT'"
  );
  console.log('✅ Updated funding, affected rows:', fundRes.affectedRows);

  // 4. Research: faculty_id to ABCDEF1233
  await db.query("UPDATE faculty_research SET faculty_id = 'ABCDEF1233' WHERE faculty_id = 'DEFAULT'");

  // 5. Awards: faculty_id to ABCDEF1233
  await db.query("UPDATE faculty_awards SET faculty_id = 'ABCDEF1233' WHERE faculty_id = 'DEFAULT'");

  // 6. Workshops: faculty_id to ABCDEF1233
  await db.query("UPDATE faculty_workshops SET faculty_id = 'ABCDEF1233' WHERE faculty_id = 'DEFAULT'");

  // 7. FDP: faculty_id to ABCDEF1233
  await db.query("UPDATE faculty_fdp SET faculty_id = 'ABCDEF1233' WHERE faculty_id = 'DEFAULT'");

  console.log('✅ All tables successfully updated to Mr. nikhil (ABCDEF1233)');
  process.exit(0);
}

updateRecords().catch((err) => {
  console.error('Update failed:', err);
  process.exit(1);
});
