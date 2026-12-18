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
  const existingFaculty = [];
  const existingMobiles = [];
  const db = {
    getConnection: async () => connection,
    query: async (sql, params) => {
      if (sql.includes('FROM departments')) return [[{ dept_code: 'BH' }]];
      if (sql.includes('FROM faculty_profiles')) return [[{ registration_data: JSON.stringify(saved), profile_photo_public_id: 'photo', signature_public_id: 'signature' }]];
      if (sql.includes('FROM faculty') && sql.includes('REPLACE(REPLACE')) return [existingMobiles];
      if (sql.includes('FROM faculty')) return [existingFaculty];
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
    mobile: '+91 9876543210',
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

test('faculty profile update updates fields, experience, and photo while locking ID and department', async () => {
  let saved = {
    facultyId: 'BH0001',
    fullName: 'Old Name',
    email: 'old@example.com',
    title: 'Dr.',
    department: 'Basic Science and Humanities (Others)',
    designation: 'Assistant Professor',
    pgStream: 'Science',
    pgCourse: 'M.Sc Physics',
    ugCourse: 'B.Sc',
    teachingExpLecturerAsstProf: 1,
    teachingExpAssocProf: 0,
    teachingExpProf: 2,
    industryExpYears: 0,
    researchExpYears: 0,
    otherExpYears: 0,
    experienceAsOfDate: '2026-01-01',
    declarationAccepted: true,
  };
  let updatedUsersEmail;
  let updatedFacultyParams;
  let updatedProfileParams;
  let deletedIds = [];

  const connection = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release() {},
    query: async (sql, values) => {
      if (sql.includes('UPDATE users SET email')) updatedUsersEmail = values;
      if (sql.includes('UPDATE faculty\n') || sql.includes('UPDATE faculty ')) updatedFacultyParams = values;
      if (sql.includes('UPDATE faculty_profiles')) {
        updatedProfileParams = values;
        saved = JSON.parse(values[3]);
      }
      return [{ affectedRows: 1 }];
    },
  };
  const db = {
    getConnection: async () => connection,
    query: async (sql) => {
      if (sql.includes('FROM faculty_profiles')) {
        return [[{
          faculty_id: 'BH0001',
          department: 'Basic Science and Humanities (Others)',
          title: saved.title,
          full_name: saved.fullName,
          designation: saved.designation,
          registration_data: JSON.stringify(saved),
          profile_photo_public_id: 'old-photo',
          signature_public_id: 'old-sig',
        }]];
      }
      if (sql.includes('FROM users WHERE LOWER(email)')) return [[]];
      return [[]];
    },
  };

  const exports = {};
  const dependencies = {
    bcryptjs: { hash: async () => 'hash' },
    '../config/db': db,
    '../services/facultyExperience': require('../services/facultyExperience'),
    '../services/facultyRegistration': require('../services/facultyRegistration'),
    '../services/registrationImages': {
      RegistrationImageError: class extends Error {},
      uploadRegistrationImages: async (_files, role, _ids, options) => {
        assert.equal(role, 'faculty');
        if (options?.signatureOnly) return ['new-signature'];
        assert.equal(options?.photoOnly, true);
        return ['new-photo'];
      },
      deleteRegistrationImages: async (ids) => { deletedIds.push(...ids); },
      getProfilePhotoUrl: (id) => `url:${id}`,
    },
  };

  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, 'facultyController.js'), 'utf8'),
    { exports, require: (name) => dependencies[name], console },
  );

  let code = 200;
  let body;
  const res = {
    status(value) { code = value; return this; },
    json(value) { body = value; return this; },
    set() {},
  };

  await exports.updateFacultyProfile({
    user: { id: 42, role: 'faculty' },
    files: {
      profilePhoto: [{ originalname: 'portrait.jpg' }],
      signature: [{ originalname: 'sig.png' }],
    },
    body: {
      facultyId: 'EVIL999',
      department: 'Computer Science and Engineering',
      fullName: 'Updated Faculty Name',
      email: 'updated@example.com',
      title: 'Prof.',
      designation: 'Associate Professor',
      teachingExpLecturerAsstProf: '3.5',
    },
  }, res);

  assert.equal(code, 200);
  assert.deepEqual(Array.from(updatedUsersEmail), ['updated@example.com', 42]);
  assert.equal(updatedFacultyParams[0], 'Prof. Updated Faculty Name');
  assert.equal(updatedProfileParams[4], 'new-photo');
  assert.equal(updatedProfileParams[5], 'new-signature');
  assert.deepEqual(deletedIds, ['old-photo', 'old-sig']);
  assert.equal(body.profile.facultyId, 'BH0001');
  assert.equal(body.profile.department, 'Basic Science and Humanities (Others)');
  assert.equal(body.profile.fullName, 'Updated Faculty Name');
  assert.equal(body.profile.profilePhotoUrl, 'url:new-photo');
  assert.equal(body.profile.signatureUrl, 'url:new-signature');
  assert.equal(body.profile.totalProfessionalExperience, 5.5);
});

test('changePassword validates current password and updates user and faculty credentials', async () => {
  let updatedQueries = [];
  const connection = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release() {},
    query: async (sql, values) => {
      updatedQueries.push({ sql, values });
      return [{ affectedRows: 1 }];
    },
  };
  const db = {
    getConnection: async () => connection,
    query: async (sql) => {
      if (sql.includes('SELECT id, password_hash, role FROM users')) {
        return [[{ id: 7, password_hash: 'stored-hash', role: 'faculty' }]];
      }
      return [[]];
    },
  };

  const exports = {};
  const dependencies = {
    bcryptjs: {
      compare: async (plain) => plain === 'OldPass123!',
      genSalt: async () => 'salt',
      hash: async (pw) => `hashed:${pw}`,
    },
    '../services/passwords': { matchesPassword: async plain => plain === 'OldPass123!' },
    '../services/superAdminSeed': { ensureDefaultSuperAdmin: async () => {} },
    '../services/accountBlockSchema': { ensureAccountBlockColumns: async () => {} },
    jsonwebtoken: { sign: () => 'jwt' },
    '../config/db': db,
    '../services/firstLoginOtp': { createFirstLoginService: () => ({}) },
    '../services/otpMailer': { sendFirstLoginOtp: async () => {} },
    '../services/hodProfiles': { createHodProfileService: () => ({}) },
    '../services/registrationImages': {
      RegistrationImageError: class extends Error {},
      uploadRegistrationImages: async () => [],
      deleteRegistrationImages: async () => {},
    },
  };

  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, 'authController.js'), 'utf8'),
    { exports, require: (name) => dependencies[name], console, process },
  );

  const makeRes = () => {
    const res = {
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = payload; return this; },
      set() {},
    };
    return res;
  };

  const wrongRes = makeRes();
  await exports.changePassword({
    user: { id: 7, username: 'EC0001' },
    body: { currentPassword: 'WrongPassword', newPassword: 'NewPassword1!', confirmPassword: 'NewPassword1!' },
  }, wrongRes);
  assert.equal(wrongRes.statusCode, 400);
  assert.equal(wrongRes.body.message, 'Current password is incorrect.');

  const okRes = makeRes();
  await exports.changePassword({
    user: { id: 7, username: 'EC0001' },
    body: { currentPassword: 'OldPass123!', newPassword: 'NewPassword1!', confirmPassword: 'NewPassword1!' },
  }, okRes);
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.body.message, 'Password updated successfully.');
  assert.equal(updatedQueries.length, 2);
  assert.deepEqual(Array.from(updatedQueries[0].values), ['NewPassword1!', 7]);
  assert.deepEqual(Array.from(updatedQueries[1].values), ['NewPassword1!', 'EC0001']);
});

test('registerFaculty validates Indian 10-digit mobile, email format, and rejects duplicate mobile or email', async () => {
  const existingUsers = [];
  const existingMobiles = [];
  const connection = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release() {},
    query: async () => [{ insertId: 55 }],
  };
  const db = {
    getConnection: async () => connection,
    query: async (sql, params) => {
      if (sql.includes('FROM departments')) return [[{ dept_code: 'EC' }]];
      if (sql.includes('FROM users WHERE UPPER(username)')) {
        const hit = existingUsers.find((u) => u.username === params[0] || u.email === params[1]);
        return [hit ? [hit] : []];
      }
      if (sql.includes('REPLACE(REPLACE')) {
        const hit = existingMobiles.find((m) => params[0].includes(m));
        return [hit ? [{ faculty_id: 'EC0099' }] : []];
      }
      if (sql.includes('FROM faculty')) return [[]];
      return [[]];
    },
  };
  const exports = {};
  const dependencies = {
    bcryptjs: { hash: async () => 'hash' },
    '../config/db': db,
    '../services/facultyExperience': require('../services/facultyExperience'),
    '../services/facultyRegistration': require('../services/facultyRegistration'),
    '../services/registrationImages': {
      RegistrationImageError: class extends Error {},
      uploadRegistrationImages: async () => ['p1', 's1'],
      deleteRegistrationImages: async () => {},
      getProfilePhotoUrl: () => 'url',
    },
  };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, 'facultyController.js'), 'utf8'),
    { exports, require: (name) => dependencies[name], console },
  );

  const makeRes = () => ({
    code: 200,
    body: null,
    status(c) { this.code = c; return this; },
    json(b) { this.body = b; return this; },
    set() {},
  });

  const baseBody = {
    facultyId: 'EC0010',
    fullName: 'Nikhil Rao',
    email: 'nikhil@ajiet.edu.in',
    title: 'Prof.',
    department: 'Electronics & Communication Engineering',
    designation: 'Assistant Professor',
    mobile: '+91 9876543210',
    pgStream: 'Engineering & Technology',
    pgCourse: 'M.Tech',
    ugCourse: 'B.E.',
    declarationAccepted: true,
  };

  // Invalid email
  const badEmailRes = makeRes();
  await exports.registerFaculty({ files: {}, body: { ...baseBody, email: 'invalid@domain' } }, badEmailRes);
  assert.equal(badEmailRes.code, 400);
  assert.match(badEmailRes.body.message, /valid email/);

  // Non-10-digit Indian phone
  const badPhoneRes = makeRes();
  await exports.registerFaculty({ files: {}, body: { ...baseBody, mobile: '+91 987654321' } }, badPhoneRes);
  assert.equal(badPhoneRes.code, 400);
  assert.match(badPhoneRes.body.message, /Indian phone numbers must contain 10 digits/);

  // Duplicate mobile number
  existingMobiles.push('+919876543210');
  const dupPhoneRes = makeRes();
  await exports.registerFaculty({ files: {}, body: baseBody }, dupPhoneRes);
  assert.equal(dupPhoneRes.code, 409);
  assert.match(dupPhoneRes.body.message, /mobile number is already registered/);
  existingMobiles.length = 0;

  // Duplicate email
  existingUsers.push({ username: 'EC0005', email: 'nikhil@ajiet.edu.in' });
  const dupEmailRes = makeRes();
  await exports.registerFaculty({ files: {}, body: baseBody }, dupEmailRes);
  assert.equal(dupEmailRes.code, 409);
  assert.match(dupEmailRes.body.message, /email address is already registered/);
});
