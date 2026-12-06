const db = require('../src/config/db');

async function migrate() {
  const [[column]] = await db.query(
    "SHOW COLUMNS FROM student_extracurricular_activities WHERE Field = 'category'"
  );
  if (!column || !column.Type.startsWith('enum(')) {
    throw new Error('Expected an ENUM category column on student_extracurricular_activities.');
  }
  const additions = ['Technical Activities', 'Hackathons']
    .filter((category) => !column.Type.includes(`'${category}'`));
  if (additions.length) {
    // Append values so existing ENUM indexes and saved categories remain unchanged.
    const type = `${column.Type.slice(0, -1)},${additions.map((value) => `'${value}'`).join(',')})`;
    await db.query(`ALTER TABLE student_extracurricular_activities MODIFY COLUMN category ${type} NOT NULL`);
  }
  console.log('Technical Activities and Hackathons categories are ready.');
}

migrate().catch((error) => {
  console.error('Activity category migration failed:', error.message);
  process.exitCode = 1;
}).finally(() => db.end());
