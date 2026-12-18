const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const studentEditPermission = require('../services/studentEditPermission');

function buildAuthController({ editEnabled = false } = {}) {
  const state = {
    settings: editEnabled
      ? [
          {
            setting_key: studentEditPermission.STUDENT_PROFILE_EDIT_KEY,
            setting_value: '1',
            version: 1,
            updated_by: 'admin',
            updated_at: new Date('2026-12-17T10:00:00Z'),
          },
        ]
      : [],
    reads: new Set(),
    users: [
      { id: 101, username: '4JK25EC019', email: 'harsha@ajiet.edu.in', role: 'student' },
      { id: 102, username: '4JK25EC020', email: 'other@ajiet.edu.in', role: 'student' },
    ],
    profiles: [
      {
        user_id: 101,
        usn: '4JK25EC019',
        full_name: 'HARSHA',
        email: 'harsha@ajiet.edu.in',
        mobile_country_code: '+91',
        mobile: '9876543210',
        branch: 'B.E. in Electronics & Communication Engineering',
        section: 'Section A',
        current_semester: 'Semester 3',
        enrolled_year: '2025',
        program_type: 'UG',
        admission_quota: 'CET',
        dob: '2006-05-12',
        gender: 'Male',
        blood_group: 'O+',
        place_of_stay: 'Day Scholar',
        religion: 'Hindu',
        caste: 'Bunt',
        category: '2A',
        aadhaar_number: '123412341234',
        address_line1: 'Mangaluru',
        city: 'Mangaluru',
        district: 'Dakshina Kannada',
        state: 'Karnataka',
        pincode: '575001',
        parent_contact_type: 'Parents',
        father_name: 'RAMESH',
        father_occupation: 'Business',
        father_mobile_country_code: '+91',
        father_mobile: '9988776655',
        mother_name: 'LATHA',
        mother_occupation: 'Homemaker',
        mother_mobile_country_code: '+91',
        mother_mobile: '9988776644',
        profile_photo_public_id: '',
      },
      {
        user_id: 102,
        usn: '4JK25EC020',
        email: 'other@ajiet.edu.in',
        mobile_country_code: '+91',
        mobile: '9111222333',
      },
    ],
  };

  const query = async (sql, params = []) => {
    if (sql.includes('CREATE TABLE IF NOT EXISTS')) return [[]];
    if (sql.includes('FROM erp_system_settings')) {
      const row = state.settings.find((s) => s.setting_key === params[0]);
      return [row ? [row] : []];
    }
    if (sql.includes('FROM student_edit_notice_reads')) {
      return [state.reads.has(`${params[0]}:${params[1]}`) ? [{ found: 1 }] : []];
    }
    if (sql.includes('INSERT IGNORE INTO student_edit_notice_reads')) {
      state.reads.add(`${params[0]}:${params[1]}`);
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('SELECT * FROM student_profiles WHERE user_id = ?')) {
      const row = state.profiles.find((p) => p.user_id === params[0]);
      return [row ? [row] : []];
    }
    if (sql.includes('SELECT id FROM users WHERE LOWER(email) = ? AND id <> ?')) {
      const dup = state.users.find((u) => u.email.toLowerCase() === params[0] && u.id !== params[1]);
      return [dup ? [{ id: dup.id }] : []];
    }
    if (sql.includes('FROM student_profiles') && sql.includes('user_id <> ?')) {
      const dup = state.profiles.find(
        (p) => p.mobile === params[0] && (p.mobile_country_code || '+91') === params[1] && p.user_id !== params[2],
      );
      return [dup ? [{ user_id: dup.user_id }] : []];
    }
    if (sql.includes('UPDATE users SET email = ? WHERE id = ?')) {
      const user = state.users.find((u) => u.id === params[1]);
      if (user) user.email = params[0];
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('UPDATE student_profiles')) {
      const userId = params[params.length - 1];
      const profile = state.profiles.find((p) => p.user_id === userId);
      if (profile) {
        profile.full_name = params[0];
        profile.district = params[18];
        profile.city = params[19];
        profile.email = params[14];
        profile.mobile_country_code = params[15];
        profile.mobile = params[16];
      }
      return [{ affectedRows: 1 }];
    }
    return [[]];
  };

  const connection = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release() {},
    query,
  };

  const db = { query, getConnection: async () => connection };
  const exports = {};
  const dependencies = {
    bcryptjs: { genSalt: async () => 'salt', hash: async () => 'hashed-pw' },
    jsonwebtoken: jwt,
    '../config/db': db,
    '../services/firstLoginOtp': { createFirstLoginService: () => ({}) },
    '../services/otpMailer': { sendFirstLoginOtp: async () => {} },
    '../services/hodProfiles': { createHodProfileService: () => ({}) },
    '../services/registrationImages': {
      RegistrationImageError: class extends Error {},
      uploadRegistrationImages: async () => ['photo-id', 'sig-id'],
      deleteRegistrationImages: async () => {},
      getProfilePhotoUrl: () => '',
    },
    '../services/superAdminSeed': { ensureDefaultSuperAdmin: async () => {} },
    '../services/accountBlockSchema': { ensureAccountBlockColumns: async () => {} },
    '../services/studentEditPermission': studentEditPermission,
  };

  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, 'authController.js'), 'utf8'),
    {
      exports,
      require: (name) => dependencies[name],
      process: { env: { JWT_SECRET: 'test-secret' } },
      console: { error() {} },
    },
  );

  return { exports, state };
}

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
    set() {},
  };
}

test('getProfile exposes studentProfileEditEnabled and markStudentProfileEditNoticeRead marks read', async () => {
  const { exports } = buildAuthController({ editEnabled: true });

  const profileRes1 = makeRes();
  await exports.getProfile({ user: { id: 101, role: 'student' } }, profileRes1);
  assert.equal(profileRes1.statusCode, 200);
  assert.equal(profileRes1.body.profile.studentProfileEditEnabled, true);
  assert.equal(profileRes1.body.profile.studentProfileEditVersion, 1);
  assert.equal(profileRes1.body.profile.studentProfileEditNoticeRead, false);

  const ackRes = makeRes();
  await exports.markStudentProfileEditNoticeRead(
    { user: { id: 101, role: 'student' }, body: { version: 1 } },
    ackRes,
  );
  assert.equal(ackRes.statusCode, 200);

  const profileRes2 = makeRes();
  await exports.getProfile({ user: { id: 101, role: 'student' } }, profileRes2);
  assert.equal(profileRes2.body.profile.studentProfileEditNoticeRead, true);
});

test('updateStudentProfile blocks edits when disabled, enforces uniqueness, and saves when enabled', async () => {
  const locked = buildAuthController({ editEnabled: false });
  const lockedRes = makeRes();
  await locked.exports.updateStudentProfile(
    {
      user: { id: 101, role: 'student' },
      body: { fullName: 'HARSHA K', email: 'harsha@ajiet.edu.in', mobile: '9876543210' },
    },
    lockedRes,
  );
  assert.equal(lockedRes.statusCode, 403);

  const unlocked = buildAuthController({ editEnabled: true });

  const dupEmailRes = makeRes();
  await unlocked.exports.updateStudentProfile(
    {
      user: { id: 101, role: 'student' },
      body: { fullName: 'HARSHA K', email: 'other@ajiet.edu.in', mobile: '9876543210' },
    },
    dupEmailRes,
  );
  assert.equal(dupEmailRes.statusCode, 409);

  const dupMobileRes = makeRes();
  await unlocked.exports.updateStudentProfile(
    {
      user: { id: 101, role: 'student' },
      body: { fullName: 'HARSHA K', email: 'harsha@ajiet.edu.in', mobile: '9111222333' },
    },
    dupMobileRes,
  );
  assert.equal(dupMobileRes.statusCode, 409);

  const okRes = makeRes();
  await unlocked.exports.updateStudentProfile(
    {
      user: { id: 101, role: 'student' },
      body: {
        fullName: 'HARSHA K',
        email: 'harsha.updated@ajiet.edu.in',
        mobileCountryCode: '+91',
        mobile: '9876543210',
        city: 'Udupi',
      },
    },
    okRes,
  );
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.body.profile.full_name, 'HARSHA K');
  assert.equal(okRes.body.profile.email, 'harsha.updated@ajiet.edu.in');
  assert.equal(okRes.body.profile.city, 'Udupi');
});
