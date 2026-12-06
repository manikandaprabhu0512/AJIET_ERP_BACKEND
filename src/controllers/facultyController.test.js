const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('faculty registration and profile fetching preserve the updated form contract', async () => {
  let saved;
  let savedImageIds;
  const files = { profilePhoto: [{ originalname: 'photo.png' }], signature: [{ originalname: 'signature.png' }] };
  const connection = {
    beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {},
    query: async (sql, values) => {
      if (sql.includes('INSERT INTO faculty_profiles')) {
        saved = JSON.parse(values[6]);
        savedImageIds = values.slice(7, 9);
      }
      return [{ insertId: 123 }];
    },
  };
  const db = {
    getConnection: async () => connection,
    query: async (sql) => {
      if (sql.includes('FROM departments')) return [[{ dept_code: 'BH' }]];
      if (sql.includes('FROM faculty_profiles')) return [[{ registration_data: JSON.stringify(saved), profile_photo_public_id: 'photo' }]];
      return [[]];
    },
  };
  const exports = {};
  const dependencies = {
    bcryptjs: { hash: async () => 'hash' }, '../config/db': db,
    '../services/facultyExperience': require('../services/facultyExperience'),
    '../services/facultyRegistration': require('../services/facultyRegistration'),
    '../services/registrationImages': {
      RegistrationImageError: class extends Error {}, uploadRegistrationImages: async (uploadedFiles, role) => {
        assert.equal(uploadedFiles, files);
        assert.equal(role, 'faculty');
        return ['photo', 'signature'];
      },
      deleteRegistrationImages: async () => {}, getProfilePhotoUrl: () => 'signed-photo-url',
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'facultyController.js'), 'utf8'), { exports, require: (name) => dependencies[name], console });
  let code, body;
  const res = { status(value) { code = value; return this; }, json(value) { body = value; return this; }, set() {} };
  await exports.registerFaculty({ files, body: {
    facultyId: 'BH0001', fullName: 'Test Faculty', email: 'test@example.com', title: 'Dr.',
    department: 'Basic Science and Humanities (Others)', designation: 'Assistant Professor',
    pgStream: 'Science', pgCourse: 'Manual PG course', ugCourse: 'Manual UG course', phdCourse: 'Manual PhD course',
    vidwanId: 'VID123', aicteId: 'AICTE123', vtuId: '', teachingExpLecturerAsstProf: '', industryExpYears: '',
    teachingExpProf: '2.5', declarationAccepted: true, awards: 'obsolete', licInstitutionName: 'obsolete',
  } }, res);
  assert.equal(code, 201);
  assert.deepEqual(Array.from(savedImageIds), ['photo', 'signature']);
  assert.equal(saved.vidwanId, 'VID123');
  assert.equal(saved.aicteId, 'AICTE123');
  assert.equal(saved.vtuId, '');
  assert.equal(saved.teachingExpLecturerAsstProf, 0);
  assert.equal(saved.industryExpYears, 0);
  assert.equal(saved.awards, undefined);
  assert.equal(saved.licInstitutionName, undefined);
  await exports.getFacultyProfile({ user: { id: 123, role: 'faculty' } }, res);
  assert.equal(body.profile.totalProfessionalExperience, 2.5);
  assert.equal(body.profile.profilePhotoUrl, 'signed-photo-url');
  assert.equal(body.profile.pgCourse, 'Manual PG course');
});
