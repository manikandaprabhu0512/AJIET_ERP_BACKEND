const db = require('../src/config/db');

const RENAMES = [
  ['HODCSE', 'HODCS'],
  ['HODECE', 'HODEC'],
  ['HODAIML', 'HODAI'],
  ['HODAIDS', 'HODAD'],
  ['HODICB', 'HODIC'],
  ['HODMBA', 'HODMB'],
  ['HODMCA', 'HODMC'],
  ['HOD_EC', 'HODXY'],
];

async function migrate(apply) {
  const connection = await db.getConnection();
  try {
    const [columns] = await connection.query('SHOW COLUMNS FROM faculty');
    const facultyColumns = columns.map(({ Field }) => Field);
    const [references] = await connection.query(`
      SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME IN ('faculty_id', 'username', 'allocated_by')
      ORDER BY TABLE_NAME`);
    const affected = [];
    if (apply) await connection.beginTransaction();

    for (const [oldId, newId] of RENAMES) {
      const [[source]] = await connection.query(
        'SELECT faculty_id, is_hod, email FROM faculty WHERE faculty_id = ? FOR UPDATE', [oldId]);
      const [[target]] = await connection.query(
        'SELECT faculty_id FROM faculty WHERE faculty_id = ? FOR UPDATE', [newId]);
      if (!source && target) continue; // Already migrated.
      if (!source) throw new Error(`Missing HOD account ${oldId}.`);
      if (!source.is_hod) throw new Error(`${oldId} is not a HOD account.`);
      if (target) throw new Error(`Target ID ${newId} already exists.`);
      affected.push(`${oldId} -> ${newId}`);
      if (!apply) continue;

      const quotedColumns = facultyColumns.map(name => `\`${name}\``).join(', ');
      const selectedColumns = facultyColumns.map(name =>
        name === 'faculty_id' || name === 'email' ? '?' : `\`${name}\``).join(', ');
      await connection.query(
        `INSERT INTO faculty (${quotedColumns}) SELECT ${selectedColumns} FROM faculty WHERE faculty_id = ?`,
        [newId, `hod-migration-${newId.toLowerCase()}@example.invalid`, oldId]);

      for (const { TABLE_NAME: table, COLUMN_NAME: column } of references) {
        if (table === 'faculty') continue;
        // Identifiers come exclusively from information_schema for this database.
        if (!/^[A-Za-z0-9_]+$/.test(table) || !/^[A-Za-z0-9_]+$/.test(column)) {
          throw new Error('Unexpected database identifier.');
        }
        try {
          await connection.query(
            `UPDATE \`${table}\` SET \`${column}\` = ? WHERE \`${column}\` = ?`,
            [newId, oldId]);
        } catch (error) {
          throw new Error(`Could not migrate ${oldId} in ${table}.${column}: ${error.code || error.message}`);
        }
      }
      await connection.query('DELETE FROM faculty WHERE faculty_id = ?', [oldId]);
      await connection.query('UPDATE faculty SET email = ? WHERE faculty_id = ?', [source.email, newId]);
    }

    if (apply) await connection.commit();
    console.log(`${apply ? 'Renamed' : 'Would rename'} ${affected.length} HOD accounts: ${affected.join(', ') || 'none'}`);
  } catch (error) {
    if (apply) await connection.rollback();
    throw error;
  } finally {
    connection.release();
    await db.end();
  }
}

migrate(process.argv.includes('--apply')).catch(error => {
  console.error('HOD ID migration failed:', error.code || error.message);
  process.exitCode = 1;
});
