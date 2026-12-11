const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const jwt = require('jsonwebtoken');

function buildAuthController({ existingUsers = [], existingMobiles = [], existingAadhaars = [] } = {}) {
  const insertedProfiles = [];
  const connection = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release() {},
    query: async (sql, values) => {
      if (sql.includes('INSERT INTO users')) return [{ insertId: 101 }];
      if (sql.includes('INSERT INTO student_profiles')) {
        insertedProfiles.push(values[0]);
        return [{ affectedRows: 1 }];
      }
      return [[]];
    },
  };

  const db = {
    getConnection: async () => connection,
    query: async (sql, params) => {
      if (sql.includes('FROM users WHERE username = ? OR email = ?')) {
        const hit = existingUsers.some((u) => u.username === params[0] || u.email === params[1]);
        return [hit ? [{ id: 1 }] : []];
      }
      if (sql.includes('TRIM(mobile) = ?')) {
        const hit = existingMobiles.some(
          (m) => m.mobile === params[0] && (m.mobile_country_code || '+91') === params[1],
        );
        return [hit ? [{ user_id: 2 }] : []];
      }
      if (sql.includes('TRIM(aadhaar_number) = ?')) {
        const hit = existingAadhaars.some((a) => a === params[0]);
        return [hit ? [{ user_id: 3 }] : []];
      }
      if (sql.includes('abc_id = ?')) return [[]];
      return [[]];
    },
  };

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
    },
  };

  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, 'authController.js'), 'utf8'),
    { exports, require: (name) => dependencies[name], process: { env: { JWT_SECRET: 'test-secret' } }, console: { error() {} } },
  );

  return { exports, insertedProfiles };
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

const validStudentBody = {
  usn: '4JK26CS001',
  email: 'student@example.com',
  fullName: 'TEST STUDENT',
  aadhaarNumber: '123456789012',
  mobileCountryCode: '+91',
  mobile: '9876543210',
  fatherMobileCountryCode: '+91',
  fatherMobile: '9876543211',
  parentContactType: 'Parents',
  branch: 'B.E. in Computer Science & Engineering',
};

test('registerStudent enforces strictly 10 digits for Indian (+91) phone numbers', async () => {
  const { exports } = buildAuthController();

  for (const badMobile of ['987654321', '98765432101']) {
    const res = makeRes();
    await exports.registerStudent({
      files: {},
      body: { ...validStudentBody, mobile: badMobile },
    }, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /Indian phone numbers must contain 10 digits/);
  }

  const badFatherRes = makeRes();
  await exports.registerStudent({
    files: {},
    body: { ...validStudentBody, fatherMobile: '123456789012' },
  }, badFatherRes);
  assert.equal(badFatherRes.statusCode, 400);
  assert.match(badFatherRes.body.message, /Indian phone numbers must contain 10 digits/);
});

test('registerStudent rejects duplicate student mobile number and duplicate Aadhaar number', async () => {
  const dupMobile = buildAuthController({
    existingMobiles: [{ mobile_country_code: '+91', mobile: '9876543210' }],
  });
  const res1 = makeRes();
  await dupMobile.exports.registerStudent({ files: {}, body: validStudentBody }, res1);
  assert.equal(res1.statusCode, 409);
  assert.equal(res1.body.message, 'This student mobile number is already registered.');

  const dupAadhaar = buildAuthController({
    existingAadhaars: ['123456789012'],
  });
  const res2 = makeRes();
  await dupAadhaar.exports.registerStudent({ files: {}, body: validStudentBody }, res2);
  assert.equal(res2.statusCode, 409);
  assert.equal(res2.body.message, 'This Aadhaar number is already registered.');
});

test('registerStudent allows valid 10-digit +91 mobile and unique 12-digit Aadhaar', async () => {
  const { exports, insertedProfiles } = buildAuthController();
  const res = makeRes();
  await exports.registerStudent({ files: {}, body: validStudentBody }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(insertedProfiles.length, 1);
  assert.equal(insertedProfiles[0][4], '+91');
  assert.equal(insertedProfiles[0][5], '9876543210');
  assert.equal(insertedProfiles[0][19], '123456789012');
});
