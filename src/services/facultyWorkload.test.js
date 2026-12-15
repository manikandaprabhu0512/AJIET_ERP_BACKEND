const { test } = require('node:test');
const assert = require('node:assert/strict');
const { withFacultyWorkload } = require('./facultyWorkload');

test('theory shares each component and rounds up, without changing curriculum hours', () => {
  const input = { subject_category: 'PCC', teaching_hours: '3:0:6:0', assigned_faculty_count: 1 };
  assert.equal(withFacultyWorkload(input).workload_hours, '3:0:6:0');
  assert.equal(withFacultyWorkload({ ...input, assigned_faculty_count: 2 }).workload_hours, '2:0:3:0');
  assert.equal(withFacultyWorkload({ ...input, assigned_faculty_count: 3 }).workload_hours, '1:0:2:0');
  assert.equal(withFacultyWorkload({ ...input, teaching_hours: '3:1:2:1', assigned_faculty_count: 2 }).workload_hours, '2:1:1:1');
  assert.equal(input.teaching_hours, '3:0:6:0');
});

test('IPCC shares L/T/S but every faculty retains full P hours', () => {
  for (const [count, expected] of [[1, '3:0:6:0'], [2, '2:0:6:0'], [3, '1:0:6:0']]) {
    const result = withFacultyWorkload({ subject_type: 'IPCC', teaching_hours: '3:0:6:0', assigned_faculty_count: count });
    assert.equal(result.workload_hours, expected);
    assert.equal(result.workload_total_hours, Number(expected[0]) + 6);
  }
  assert.equal(withFacultyWorkload({ subject_category: 'IPCC', teaching_hours: '3:1:6:1', assigned_faculty_count: 2 }).workload_hours, '2:1:6:1');
});

test('lab keeps all hours for each person; removing a colleague restores full theory share', () => {
  const row = { subject_category: 'LAB', teaching_hours: '0:0:6:0', assigned_faculty_count: 4 };
  assert.equal(withFacultyWorkload(row).workload_hours, '0:0:6:0');
  assert.equal(withFacultyWorkload(row).workload_total_hours, 6);
  const theory = { subject_category: 'PCC', teaching_hours: '3:0:0:0', assigned_faculty_count: 2 };
  assert.equal(withFacultyWorkload(theory).workload_hours, '2:0:0:0');
  assert.equal(withFacultyWorkload({ ...theory, assigned_faculty_count: 1 }).workload_hours, '3:0:0:0');
});

test('zero and legacy numeric hours work; malformed hours do not produce invented workload', () => {
  assert.equal(withFacultyWorkload({ teaching_hours: '0:0:0:0', assigned_faculty_count: 2 }).workload_total_hours, 0);
  assert.equal(withFacultyWorkload({ teaching_hours: 5, assigned_faculty_count: 2 }).workload_hours, '3');
  for (const teaching_hours of [null, '', '3::2:0', 'bad', '3:2', '-1:0:0:0']) {
    assert.equal(withFacultyWorkload({ teaching_hours }).workload_total_hours, null);
  }
});
