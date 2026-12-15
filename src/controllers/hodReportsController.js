const db = require('../config/db');
const { curriculumFacultyCountSql, withFacultyWorkload } = require('../services/facultyWorkload');
const { getStudentBranchValues } = require('../services/departmentScope');
const { attendanceClock } = require('../services/attendanceWindow');
const { studentTables, facultyTable, subjectColumns, allotmentColumns } = require('../services/hodReportData');

const titles = { students: 'Student Report', faculty: 'Faculty Report', subjects: 'Subject Report', allotments: 'Subject Allotment Report' };
const equalText = (a, b) => `CONVERT(${a} USING utf8mb4) COLLATE utf8mb4_unicode_ci = CONVERT(${b} USING utf8mb4) COLLATE utf8mb4_unicode_ci`;

async function hodDepartment(req, res) {
  if (req.user?.role !== 'hod') { res.status(403).json({ message: 'HOD access is required.' }); return null; }
  const id = String(req.user.username || req.user.id || '').trim().toUpperCase();
  const [[hod]] = await db.query(`SELECT f.dept_code, d.dept_name FROM faculty f JOIN departments d ON d.dept_code = f.dept_code
    WHERE UPPER(f.faculty_id) = ? AND f.is_hod = TRUE LIMIT 1`, [id]);
  if (!hod) { res.status(403).json({ message: 'The signed-in HOD department could not be verified.' }); return null; }
  return hod;
}

function filtersFor(query) {
  const filters = Object.fromEntries(['academicYear', 'semester', 'section', 'schemeYear', 'facultyId'].map((key) => [key, String(query[key] || '').trim()]));
  if (filters.academicYear && (!/^20\d{2}-\d{2}$/.test(filters.academicYear) || (Number(filters.academicYear.slice(0, 4)) + 1) % 100 !== Number(filters.academicYear.slice(5)))) throw new Error('Select a valid academic year.');
  if (filters.semester && !/^[1-8]$/.test(filters.semester)) throw new Error('Select semester 1-8.');
  if (filters.schemeYear && !/^\d{2}$/.test(filters.schemeYear)) throw new Error('Select a two-digit scheme year.');
  if (filters.section.length > 30 || filters.facultyId.length > 50) throw new Error('A report filter is too long.');
  return filters;
}

function addFilters(filters, mapping, clauses, params) {
  for (const [key, column] of Object.entries(mapping)) {
    if (!filters[key]) continue;
    clauses.push(`${column} = ?`);
    params.push(filters[key]);
  }
}

exports.getOptions = async (req, res) => {
  try {
    const hod = await hodDepartment(req, res);
    if (!hod) return;
    const branches = getStudentBranchValues(hod.dept_code, hod.dept_name);
    const results = await Promise.all([
      db.query('SELECT DISTINCT academic_year, current_semester, section FROM student_profiles WHERE UPPER(TRIM(branch)) IN (?)', [branches]),
      db.query('SELECT DISTINCT academic_year, section FROM curriculum_subject_allotments WHERE dept_code = ?', [hod.dept_code]),
      db.query('SELECT scheme_year FROM curriculum_schemes WHERE dept_code = ? ORDER BY scheme_year DESC', [hod.dept_code]),
      db.query('SELECT faculty_id, name FROM faculty WHERE dept_code = ? ORDER BY name', [hod.dept_code]),
    ]);
    const classes = [...results[0][0], ...results[1][0]];
    const unique = (key) => [...new Set(classes.map((row) => row[key]).filter(Boolean))].sort();
    res.set('Cache-Control', 'private, no-store');
    res.json({ department: hod, academicYears: unique('academic_year').reverse(), sections: unique('section'), schemes: results[2][0].map((row) => row.scheme_year), faculties: results[3][0] });
  } catch (error) {
    console.error('HOD report options failed:', error.code || error.message);
    res.status(500).json({ message: 'Unable to load report filters.' });
  }
};

async function studentsReport(hod, filters) {
  const clauses = ['UPPER(TRIM(sp.branch)) IN (?)'];
  const params = [getStudentBranchValues(hod.dept_code, hod.dept_name)];
  addFilters(filters, { academicYear: 'sp.academic_year', semester: "CAST(REPLACE(LOWER(TRIM(sp.current_semester)), 'semester', '') AS UNSIGNED)", section: 'sp.section' }, clauses, params);
  const [students] = await db.query(`SELECT sp.usn, sp.full_name, sp.program_type, sp.branch, sp.academic_year,
    sp.current_semester, sp.section, sp.enrolled_year, sp.admission_quota, sp.email,
    CONCAT_WS(' ', sp.mobile_country_code, sp.mobile) AS mobile FROM student_profiles sp
    WHERE ${clauses.join(' AND ')} ORDER BY sp.usn`, params);
  if (!students.length) return studentTables([], [], [], []);
  const assessmentClauses = ['usn IN (?)'];
  const assessmentParams = [students.map((row) => row.usn)];
  addFilters(filters, { academicYear: 'academic_year', semester: 'semester', section: 'section' }, assessmentClauses, assessmentParams);
  const where = assessmentClauses.join(' AND ');
  const [[attendance], [marks], [legacy], [catalog]] = await Promise.all([
    db.query(`SELECT usn, academic_year, semester, section, subject_code, MAX(subject_name) AS subject_name,
      COUNT(*) AS recorded, SUM(status = 'P') AS present FROM faculty_attendance_records
      WHERE ${where} AND attendance_date <= ? GROUP BY usn, academic_year, semester, section, subject_code
      ORDER BY usn, academic_year, semester, subject_code`, [...assessmentParams, attendanceClock().date]),
    db.query(`SELECT usn, academic_year, semester, section, subject_code, subject_name, ia1, ia2, task1, task2,
      external, attendance_i, attendance_ii FROM faculty_ia_marks WHERE ${where} ORDER BY usn, academic_year, semester, subject_code`, assessmentParams),
    db.query('SELECT subject_code, subject_name, semester, credits FROM subjects WHERE dept_code = ?', [hod.dept_code]),
    db.query('SELECT subject_code, subject_name, semester, credits FROM curriculum_subjects WHERE dept_code = ?', [hod.dept_code]),
  ]);
  return studentTables(students, attendance, marks, [...legacy, ...catalog]);
}

exports.getReport = async (req, res) => {
  try {
    const hod = await hodDepartment(req, res);
    if (!hod) return;
    const category = req.params.category;
    if (!titles[category]) return res.status(category === 'lesson-plans' ? 501 : 400).json({ message: category === 'lesson-plans' ? 'Lesson plan reporting is not available yet.' : 'Select a valid report category.' });
    let filters;
    try { filters = filtersFor(req.query); } catch (error) { return res.status(400).json({ message: error.message }); }
    let tables;
    if (category === 'students') tables = await studentsReport(hod, filters);
    if (category === 'faculty') {
      const params = [hod.dept_code];
      const extra = filters.facultyId ? ' AND f.faculty_id = ?' : '';
      if (filters.facultyId) params.push(filters.facultyId);
      const [rows] = await db.query(`SELECT f.faculty_id, f.name, f.designation, f.email, f.mobile, d.dept_name AS department, fp.registration_data
        FROM faculty f JOIN departments d ON d.dept_code = f.dept_code
        LEFT JOIN faculty_profiles fp ON ${equalText('fp.faculty_id', 'f.faculty_id')}
        WHERE f.dept_code = ?${extra} ORDER BY f.name`, params);
      tables = [facultyTable(rows)];
    }
    if (category === 'subjects' || category === 'allotments') {
      const clauses = ['cs.dept_code = ?'];
      const params = [hod.dept_code];
      addFilters(filters, { schemeYear: 'cs.scheme_year', semester: 'cs.semester' }, clauses, params);
      if (category === 'subjects') {
        const [rows] = await db.query(`SELECT cs.scheme_year, cs.semester, cs.subject_code, cs.subject_name, cs.subject_category, cs.teaching_hours, cs.credits
          FROM curriculum_subjects cs WHERE ${clauses.join(' AND ')} ORDER BY cs.scheme_year DESC, cs.semester, cs.subject_number`, params);
        tables = [{ name: 'Subjects', columns: subjectColumns, rows }];
      } else {
        addFilters(filters, { academicYear: 'csa.academic_year', section: 'csa.section', facultyId: 'csa.faculty_id' }, clauses, params);
        const [rows] = await db.query(`SELECT csa.academic_year, cs.scheme_year, cs.semester, csa.section, cs.subject_code, cs.subject_name,
          csa.faculty_id, f.name AS faculty_name, cs.subject_category, cs.teaching_hours, cs.credits,
          ${curriculumFacultyCountSql()} AS assigned_faculty_count
          FROM curriculum_subject_allotments csa JOIN curriculum_subjects cs ON cs.id = csa.curriculum_subject_id AND cs.dept_code = csa.dept_code
          LEFT JOIN faculty f ON ${equalText('f.faculty_id', 'csa.faculty_id')} AND f.dept_code = csa.dept_code
          WHERE ${clauses.join(' AND ')} ORDER BY csa.academic_year DESC, cs.scheme_year, cs.semester, csa.section, cs.subject_number, csa.faculty_id`, params);
        tables = [{ name: 'Subject Allotments', columns: allotmentColumns, rows: rows.map(withFacultyWorkload) }];
      }
    }
    res.set('Cache-Control', 'private, no-store');
    return res.json({ title: titles[category], category, department: hod, filters, generatedAt: new Date().toISOString(),
      note: category === 'students' ? 'Student selection uses current class details. Attendance and IA sections contain available submitted records. Missing assessment values are blank.' : '', tables });
  } catch (error) {
    console.error('HOD report generation failed:', error.code || error.message);
    res.status(500).json({ message: 'Unable to generate report. Please try again.' });
  }
};
