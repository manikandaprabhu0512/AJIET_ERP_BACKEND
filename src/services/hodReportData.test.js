const { test } = require('node:test');
const assert = require('node:assert/strict');
const { studentTables, facultyTable, iaResults } = require('./hodReportData');

test('student reports separate details, attendance and IA and use curriculum credits', () => {
  const tables = studentTables([{ usn: '4JK25EC010', full_name: 'Sample Student' }],
    [{ usn: '4JK25EC010', semester: 3, subject_code: 'EC301', recorded: 4, present: 3 }],
    [{ usn: '4JK25EC010', semester: 3, subject_code: 'EC301', ia1: '20', ia2: '24', task1: '10', task2: '20', external: '40' }],
    [{ subject_code: 'EC301', semester: 3, subject_name: 'Sample Subject', credits: 4 }]);
  assert.equal(tables.length, 3);
  assert.equal(tables[1].rows[0].percentage, 75);
  const marks = tables[2].rows[0];
  assert.equal(marks.finalIa, 22);
  assert.equal(marks.finalTask, 15);
  assert.equal(marks.cie, 37);
  assert.equal(marks.total, 77);
  assert.equal(marks.gradeLetter, 'B');
  assert.equal(marks.credits, 4);
});

test('missing marks remain blank rather than generating totals or grades', () => {
  const result = iaResults({ ia1: null, ia2: 20 });
  assert.equal(result.finalIa, null);
  assert.equal(result.total, null);
  assert.equal(result.gradeLetter, null);
  assert.equal(studentTables([], [], [], [])[0].rows.length, 0);
});

test('faculty report excludes private registration fields', () => {
  const table = facultyTable([{ faculty_id: 'EC0001', name: 'Test Faculty', registration_data: {
    vidwanId: 'VID123', aicteId: 'AICTE123', teachingExpProf: 5,
    password: 'hidden', bankAccountNumber: 'hidden', aadhaarNumber: 'hidden', profile_photo_public_id: 'hidden',
  } }]);
  assert.equal(table.rows[0].totalProfessionalExperience, 5);
  assert.equal(table.rows[0].vidwanId, 'VID123');
  assert.equal(table.rows[0].aicteId, 'AICTE123');
  for (const key of ['password', 'bankAccountNumber', 'aadhaarNumber', 'profile_photo_public_id', 'registration_data']) assert.equal(Object.hasOwn(table.rows[0], key), false);
});
