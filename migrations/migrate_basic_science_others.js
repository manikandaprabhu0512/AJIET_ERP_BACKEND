const db = require('../src/config/db');

async function migrate() {
  const name = 'Basic Science and Humanities (Others)';
  const [existing] = await db.query(
    'SELECT dept_code FROM departments WHERE LOWER(TRIM(dept_name)) = LOWER(TRIM(?)) LIMIT 1',
    [name]
  );
  if (!existing.length) {
    const [codeRows] = await db.query('SELECT dept_name FROM departments WHERE dept_code = ?', ['BH']);
    if (codeRows.length) throw new Error('BH is already assigned to another department.');
    await db.query('INSERT INTO departments (dept_code, dept_name) VALUES (?, ?)', ['BH', name]);
  }
  console.log(`Basic Science and Humanities (Others) is ready (${existing[0]?.dept_code || 'BH'}).`);
}

migrate().catch((error) => {
  console.error('Department migration failed:', error.message);
  process.exitCode = 1;
}).finally(() => db.end());
