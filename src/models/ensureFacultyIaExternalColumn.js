async function ensureFacultyIaExternalColumn(queryable) {
  const [columns] = await queryable.query(
    "SHOW COLUMNS FROM faculty_ia_marks LIKE 'external'",
  );
  if (columns.length > 0) return;

  try {
    await queryable.query(
      "ALTER TABLE faculty_ia_marks ADD COLUMN external DECIMAL(5,2) DEFAULT NULL",
    );
  } catch (error) {
    // Another backend instance or the migration may have added the column.
    if (error.code !== "ER_DUP_FIELDNAME") throw error;
  }
}

module.exports = ensureFacultyIaExternalColumn;
