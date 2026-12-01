const db = require("../src/config/db");
const ensureFacultyIaExternalColumn = require("../src/models/ensureFacultyIaExternalColumn");

async function migrate() {
  try {
    await ensureFacultyIaExternalColumn(db);
    const [columns] = await db.query(
      "SHOW COLUMNS FROM faculty_ia_marks LIKE 'external'",
    );
    if (columns.length === 0) throw new Error("External marks column is missing.");
    console.log(`Verified faculty_ia_marks.external (${columns[0].Type}).`);
    for (const [column, definition] of [
      ["attendance_i", "DECIMAL(5,2) DEFAULT NULL"],
      ["attendance_i_captured_at", "DATETIME DEFAULT NULL"],
      ["attendance_ii", "DECIMAL(5,2) DEFAULT NULL"],
      ["attendance_ii_captured_at", "DATETIME DEFAULT NULL"],
    ]) {
      const [existing] = await db.query(
        "SHOW COLUMNS FROM faculty_ia_marks LIKE ?",
        [column],
      );
      if (existing.length === 0) {
        await db.query(`ALTER TABLE faculty_ia_marks ADD COLUMN ${column} ${definition}`);
        console.log(`Added faculty_ia_marks.${column}.`);
      } else {
        console.log(`Verified faculty_ia_marks.${column}.`);
      }
    }
  } finally {
    await db.end();
  }
}

migrate().catch((error) => {
  console.error("Faculty IA migration failed:", error.message);
  process.exitCode = 1;
});
