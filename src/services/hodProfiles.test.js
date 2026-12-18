const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHodProfileService } = require('./hodProfiles');
const { HOD_ACCOUNTS } = require('./hodAccounts');

const hodRow = {
  faculty_id: 'HODXY', faculty_name: 'Test HOD', email: 'ajieterp@ajiet.edu.in',
  dept_code: 'TEST', dept_name: 'ERP Testing Department',
  is_hod: true, is_first_login: false, is_active: true,
  title: '', full_name: '', mobile: '', mobile_country_code: '+91',
  profile_photo_public_id: null,
};

const serviceFor = row => createHodProfileService({ query: async () => [[row]] });

test('seed list includes only HODs with supplied email addresses', () => {
  assert.equal(HOD_ACCOUNTS.length, 12);
  assert.equal(new Set(HOD_ACCOUNTS.map(account => account.username)).size, 12);
  assert.deepEqual(HOD_ACCOUNTS.find(account => account.username === 'HODIS'),
    { username: 'HODIS', email: 'hodise@ajiet.edu.in', deptCode: 'ISE' });
  assert.deepEqual(HOD_ACCOUNTS.find(account => account.username === 'HODXY'),
    { username: 'HODXY', email: 'ajieterp@ajiet.edu.in', deptCode: 'TEST' });
  assert.deepEqual(HOD_ACCOUNTS.find(account => account.username === 'HODAB'),
    { username: 'HODAB', email: 'mmanikandap.ei20@rvce.edu.in', deptCode: 'TEST' });
});

test('HOD with existing account data can log in without completing a profile form', async () => {
  const result = await serviceFor(hodRow).prepareLogin({ username: 'HODXY', role: 'hod' });
  assert.equal(result.user.name, 'Test HOD');
  assert.equal(result.user.deptName, 'ERP Testing Department');
  assert.equal(result.requiresProfileCompletion, undefined);
  assert.equal(result.profileToken, undefined);
});

test('first login and inactive HOD accounts remain blocked', async () => {
  for (const changes of [{ is_first_login: true }, { is_active: false }, { is_hod: false }, { faculty_id: null }]) {
    await assert.rejects(serviceFor({ ...hodRow, ...changes }).prepareLogin({ username: 'HODXY', role: 'hod' }),
      /active HOD account/);
  }
});
