const { test } = require('node:test');
const assert = require('node:assert/strict');
const { prepareFacultyRegistration, visibleFacultyProfile } = require('./facultyRegistration');

const valid = {
  designation: 'Assistant Professor', pgStream: 'Engineering & Technology',
  pgCourse: 'Custom postgraduate course', ugCourse: 'Custom undergraduate course',
  declarationAccepted: true,
};

test('accepts free-text courses and optional VTU, Vidwan and AICTE IDs', () => {
  const result = prepareFacultyRegistration({ ...valid, phdCourse: 'Custom doctoral course', vidwanId: ' VID123 ', aicteId: ' AICTE123 ' });
  assert.equal(result.vtuId, '');
  assert.equal(result.vidwanId, 'VID123');
  assert.equal(result.aicteId, 'AICTE123');
  assert.equal(result.phdCourse, 'Custom doctoral course');
  assert.equal(result.pgCourse, valid.pgCourse);
  assert.equal(result.ugCourse, valid.ugCourse);
});

test('rejects removed designation and stream choices', () => {
  for (const designation of ['Head of Department (HOD)', 'Senior Lecturer', 'Research Scientist / Fellow', 'Lab Instructor / Technical Superintendent']) {
    assert.throws(() => prepareFacultyRegistration({ ...valid, designation }));
  }
  for (const phdStream of ['Computer Science & Engineering', 'Artificial Intelligence & Data Science', 'Electronics & Communication Engineering', 'Electrical & Electronics Engineering', 'Mechanical Engineering', 'Civil Engineering']) {
    assert.throws(() => prepareFacultyRegistration({ ...valid, phdStream }));
  }
  for (const pgStream of ['Commerce', 'Arts & Humanities']) assert.throws(() => prepareFacultyRegistration({ ...valid, pgStream }));
});

test('ignores removed fields and client-supplied derived totals', () => {
  const result = prepareFacultyRegistration({ ...valid, awards: 'Old award', vtuFacultyId: 'duplicate', licInstitutionName: 'Old LIC', memberOfVtuAcademicSenate: true, password: 'secret', totalProfessionalExperience: 999 });
  for (const field of ['awards', 'vtuFacultyId', 'licInstitutionName', 'memberOfVtuAcademicSenate', 'password', 'totalProfessionalExperience']) assert.equal(Object.hasOwn(result, field), false);
});

test('keeps mandatory courses and declaration enforced', () => {
  for (const pgCourse of ['', '   ']) assert.throws(() => prepareFacultyRegistration({ ...valid, pgCourse }));
  assert.throws(() => prepareFacultyRegistration({ ...valid, ugCourse: '' }));
  assert.throws(() => prepareFacultyRegistration({ ...valid, declarationAccepted: false }));
});

test('hides removed fields in legacy API responses without modifying stored data', () => {
  const old = { vtuFacultyId: 'VTU123', awards: 'Old award', licInstitutionName: 'Old LIC', memberOfVtuExecutiveCouncil: true };
  assert.deepEqual(visibleFacultyProfile(old), { vtuId: 'VTU123' });
  assert.equal(old.awards, 'Old award');
});
