const { calculateExperience } = require('./facultyExperience');

const columns = (pairs) => pairs.map(([key, label]) => ({ key, label }));
const studentColumns = columns([
  ['usn', 'USN'], ['full_name', 'Student Name'], ['program_type', 'Program'], ['branch', 'Department / Branch'],
  ['academic_year', 'Academic Year'], ['current_semester', 'Current Semester'], ['section', 'Section'],
  ['enrolled_year', 'Enrolled Year'], ['admission_quota', 'Admission Quota'], ['email', 'Email'], ['mobile', 'Mobile'],
]);
const identityColumns = columns([
  ['usn', 'USN'], ['name', 'Student Name'], ['academic_year', 'Academic Year'], ['semester', 'Semester'],
  ['section', 'Section'], ['subject_code', 'Subject Code'], ['subject_name', 'Subject Name'],
]);

const number = (value) => value == null || value === '' ? null : Number(value);
function iaResults(row) {
  const ia1 = number(row.ia1), ia2 = number(row.ia2), task1 = number(row.task1), task2 = number(row.task2), external = number(row.external);
  const finalIa = ia1 == null || ia2 == null ? null : (ia1 + ia2) / 2;
  const finalTask = task1 == null || task2 == null ? null : Math.min((task1 + task2) / 2, 25);
  const cie = finalIa == null || finalTask == null ? null : finalIa + finalTask;
  const total = cie == null || external == null ? null : cie + external;
  const grade = total == null ? null : [[90, 10, 'O'], [80, 9, 'A'], [70, 8, 'B'], [60, 7, 'C'], [50, 6, 'D'], [45, 5, 'E'], [40, 4, 'E'], [0, 0, 'F']].find(([min]) => total >= min);
  return { ...row, ia1, ia2, task1, task2, external, finalIa, finalTask, cie, total, gradePoint: grade?.[1] ?? null, gradeLetter: grade?.[2] ?? null };
}

function studentTables(students, attendance, marks, subjects) {
  const names = new Map(students.map((row) => [row.usn.toUpperCase(), row.full_name]));
  const catalog = new Map(subjects.map((row) => [`${row.semester}|${row.subject_code.toUpperCase()}`, row]));
  const identify = (row) => {
    const subject = catalog.get(`${row.semester}|${row.subject_code.toUpperCase()}`);
    return { ...row, name: names.get(row.usn.toUpperCase()) || '', subject_name: subject?.subject_name || row.subject_name || '', credits: subject?.credits == null ? null : Number(subject.credits) };
  };
  return [
    { name: 'Student Details', columns: studentColumns, rows: students },
    { name: 'Attendance', columns: [...identityColumns, ...columns([['recorded', 'Recorded Periods'], ['present', 'Present Periods'], ['percentage', 'Attendance %']])],
      rows: attendance.map((row) => ({ ...identify(row), recorded: Number(row.recorded), present: Number(row.present), percentage: row.recorded ? Number((100 * Number(row.present) / Number(row.recorded)).toFixed(2)) : null })) },
    { name: 'IA Results', columns: [...identityColumns, ...columns([
      ['ia1', 'IA1 /25'], ['ia2', 'IA2 /25'], ['finalIa', 'Final IA /25'], ['task1', 'Task 1'], ['task2', 'Task 2'],
      ['finalTask', 'Final Task /25'], ['cie', 'CIE /50'], ['external', 'External /50'], ['total', 'Total /100'],
      ['gradePoint', 'Grade Point'], ['credits', 'Subject Credits'], ['gradeLetter', 'Grade Letter'],
      ['attendance_i', 'Attendance I %'], ['attendance_ii', 'Attendance II %'],
    ])], rows: marks.map((row) => iaResults(identify(row))) },
  ];
}

function facultyTable(rows) {
  return {
    name: 'Faculty Details',
    columns: columns([
      ['faculty_id', 'Faculty ID'], ['name', 'Faculty Name'], ['designation', 'Designation'], ['department', 'Department'],
      ['email', 'Email'], ['mobile', 'Mobile'], ['vtuId', 'VTU ID'], ['vidwanId', 'Vidwan ID'], ['aicteId', 'AICTE ID'],
      ['doj', 'Date of Joining'], ['phdCourse', 'Ph.D. Course'], ['pgCourse', 'PG Course'], ['ugCourse', 'UG Course'],
      ['teachingExpProf', 'Professor Experience'], ['teachingExpAssocProf', 'Associate Professor Experience'],
      ['teachingExpLecturerAsstProf', 'Assistant Professor Experience'], ['industryExpYears', 'Industry Experience'],
      ['researchExpYears', 'Research Experience'], ['otherExpYears', 'Other Experience'], ['totalProfessionalExperience', 'Total Experience (Years)'],
    ]),
    rows: rows.map((row) => {
      const saved = typeof row.registration_data === 'string' ? JSON.parse(row.registration_data) : row.registration_data || {};
      const profile = calculateExperience(saved);
      // Explicit output fields exclude passwords, bank details, Aadhaar and upload IDs.
      const values = Object.fromEntries(['vtuId', 'vidwanId', 'aicteId', 'doj', 'phdCourse', 'pgCourse', 'ugCourse', 'teachingExpProf', 'teachingExpAssocProf', 'teachingExpLecturerAsstProf', 'industryExpYears', 'researchExpYears', 'otherExpYears', 'totalProfessionalExperience'].map((key) => [key, profile[key] ?? null]));
      return { ...values, faculty_id: row.faculty_id, name: row.name, designation: row.designation, department: row.department, email: row.email, mobile: row.mobile };
    }),
  };
}

const subjectColumns = columns([
  ['scheme_year', 'Scheme Year'], ['semester', 'Semester'], ['subject_code', 'Subject Code'], ['subject_name', 'Subject Name'],
  ['subject_category', 'Subject Category'], ['teaching_hours', 'Teaching Hours/Week (L:T:P:S)'], ['credits', 'Credits'],
]);
const allotmentColumns = columns([
  ['academic_year', 'Academic Year'], ['scheme_year', 'Scheme Year'], ['semester', 'Semester'], ['section', 'Section'],
  ['subject_code', 'Subject Code'], ['subject_name', 'Subject Name'], ['faculty_id', 'Faculty ID'], ['faculty_name', 'Faculty Name'],
  ['subject_category', 'Subject Category'], ['teaching_hours', 'Teaching Hours/Week (L:T:P:S)'], ['credits', 'Credits'],
  ['assigned_faculty_count', 'Assigned Faculty Count'], ['workload_hours', 'Faculty Workload/Week (L:T:P:S)'], ['workload_total_hours', 'Faculty Workload Hours/Week'],
]);

module.exports = { studentTables, facultyTable, subjectColumns, allotmentColumns, iaResults };
