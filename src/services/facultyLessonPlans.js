const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function createFacultyLessonPlans(db) {
  let tableReady;
  let legacy = false;
  async function ensureTable() {
    if (!tableReady) tableReady = db.query(`CREATE TABLE IF NOT EXISTS faculty_lesson_plans (
      allocation_id INT NOT NULL, session_type VARCHAR(10) NOT NULL,
      faculty_id VARCHAR(30) NOT NULL, plan_json JSON NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (allocation_id, session_type)
    )`).then(async () => {
      const [columns] = await db.query('SHOW COLUMNS FROM faculty_lesson_plans');
      legacy = columns.some(column => column.Field === 'entries_json');
      if (legacy && !columns.some(column => column.Field === 'supplementary_rows_json')) {
        try { await db.query('ALTER TABLE faculty_lesson_plans ADD COLUMN supplementary_rows_json LONGTEXT NULL'); }
        catch (error) { if (error.code !== 'ER_DUP_FIELDNAME') throw error; }
      }
    }).catch(error => { tableReady = undefined; throw error; });
    await tableReady;
  }
  async function allocation(facultyId, input) {
    const subjectCode = String(input.subjectCode ?? input.subject_code ?? '').trim();
    const semester = Number(input.semester);
    const section = String(input.section || '').trim();
    const academicYear = String(input.academicYear ?? input.academic_year ?? '').trim();
    const sessionType = input.sessionType ?? input.session_type ?? 'Theory';
    if (!subjectCode || !Number.isInteger(semester) || !section || !academicYear || !['Theory', 'Lab'].includes(sessionType)) throw fail('Select a valid subject, semester, section and academic year.');
    const [[row]] = await db.query(`SELECT csa.id, csa.dept_code, cs.subject_name FROM curriculum_subject_allotments csa
      JOIN curriculum_subjects cs ON cs.id = csa.curriculum_subject_id AND cs.dept_code = csa.dept_code
      WHERE UPPER(csa.faculty_id) = ? AND cs.subject_code = ? AND cs.semester = ? AND csa.section = ? AND csa.academic_year = ?`, [facultyId, subjectCode, semester, section, academicYear]);
    if (!row) throw fail('This subject and class are not allotted to you.', 403);
    return { ...row, subjectCode, semester, section, academicYear, sessionType };
  }
  return {
    ensure: ensureTable,
    async load(facultyId, input) {
      const assigned = await allocation(facultyId, input);
      await ensureTable();
      if (legacy) {
        const [[row]] = await db.query(`SELECT * FROM faculty_lesson_plans WHERE faculty_id = ? AND subject_code = ? AND semester = ? AND section = ? AND academic_year = ? AND session_type = ?`, [facultyId, assigned.subjectCode, assigned.semester, assigned.section, assigned.academicYear, assigned.sessionType]);
        if (!row) return null;
        const parse = (value, fallback) => value == null ? fallback : typeof value === 'string' ? JSON.parse(value) : value;
        return { subjectCode: row.subject_code, subjectName: row.subject_name, semester: row.semester, section: row.section, academicYear: row.academic_year, sessionType: row.session_type, totalHours: row.total_hours, fileName: row.syllabus_file_name, entries: parse(row.entries_json, []), supplementaryRows: parse(row.supplementary_rows_json, undefined), hodStatus: row.hod_status, submittedAt: row.submitted_at instanceof Date ? row.submitted_at.toISOString() : row.submitted_at };
      }
      const [[row]] = await db.query('SELECT plan_json FROM faculty_lesson_plans WHERE allocation_id = ? AND session_type = ? AND faculty_id = ?', [assigned.id, assigned.sessionType, facultyId]);
      return row ? (typeof row.plan_json === 'string' ? JSON.parse(row.plan_json) : row.plan_json) : null;
    },
    async save(facultyId, input) {
      const assigned = await allocation(facultyId, input);
      const { entries } = input;
      if (!Array.isArray(entries) || !entries.length || entries.length > 120 || Number(input.totalHours) !== entries.length) throw fail('The lecture count must match the total hours.');
      if (entries.some((row, index) => row.hourNo !== index + 1 || typeof row.plannedTopic !== 'string' || !row.plannedTopic.trim() || row.plannedTopic.length > 2000 || String(row.teachingMode || '').length > 120)) throw fail('Every lecture needs a sequential number and valid topic and teaching mode.');
      const supplementaryRows = input.supplementaryRows ?? [];
      if (!Array.isArray(supplementaryRows) || supplementaryRows.length > 5 || supplementaryRows.some(row => typeof row.rowId !== 'string' || typeof row.plannedTopic !== 'string' || row.plannedTopic.length > 2000 || !Number.isInteger(row.afterLecture) || row.afterLecture < 0 || row.afterLecture > entries.length || String(row.teachingMode || '').length > 120)) throw fail('Invalid supplementary lesson-plan rows.');
      const plan = { subjectCode: assigned.subjectCode, subjectName: assigned.subject_name, semester: assigned.semester, section: assigned.section, academicYear: assigned.academicYear, sessionType: assigned.sessionType, totalHours: entries.length, fileName: String(input.fileName || '').slice(0, 255), entries, supplementaryRows, hodStatus: 'Submitted', submittedAt: new Date().toISOString() };
      const json = JSON.stringify(plan);
      if (Buffer.byteLength(json) > 512000) throw fail('The lesson plan is too large.');
      await ensureTable();
      if (legacy) {
        await db.query(`INSERT INTO faculty_lesson_plans (faculty_id, dept_code, academic_year, semester, section, subject_code, subject_name, session_type, total_hours, syllabus_file_name, entries_json, supplementary_rows_json, hod_status, submitted_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Submitted', ?)
          ON DUPLICATE KEY UPDATE subject_name = VALUES(subject_name), total_hours = VALUES(total_hours), syllabus_file_name = VALUES(syllabus_file_name), entries_json = VALUES(entries_json), supplementary_rows_json = VALUES(supplementary_rows_json), hod_status = 'Submitted', submitted_at = VALUES(submitted_at)`, [facultyId, assigned.dept_code || '', assigned.academicYear, assigned.semester, assigned.section, assigned.subjectCode, assigned.subject_name, assigned.sessionType, plan.totalHours, plan.fileName, JSON.stringify(entries), JSON.stringify(supplementaryRows), new Date(plan.submittedAt)]);
        return plan;
      }
      await db.query('INSERT INTO faculty_lesson_plans (allocation_id, session_type, faculty_id, plan_json) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE faculty_id = VALUES(faculty_id), plan_json = VALUES(plan_json)', [assigned.id, assigned.sessionType, facultyId, json]);
      return plan;
    },
  };
}
module.exports = { createFacultyLessonPlans };
