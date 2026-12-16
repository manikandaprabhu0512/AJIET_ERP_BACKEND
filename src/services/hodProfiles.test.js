const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHodProfileService, validateHodProfile } = require('./hodProfiles');
const { HOD_ACCOUNTS } = require('./hodAccounts');

const details = { title: 'Dr.', fullName: 'Test HOD', mobile: '9876543210', mobileCountryCode: '+91', appointmentDate: '2026-01-01' };
function fixture() {
  let time = Date.now(), backup;
  const row = { faculty_id: 'HODDUMMY', dept_code: 'TEST', dept_name: 'ERP Testing Department', email: 'ic@ajiet.edu.in', is_hod: true, is_first_login: false, is_active: true, completed_at: null };
  const writes = [];
  const query = async (sql, args) => {
    if (sql.startsWith('INSERT')) return [{ affectedRows: 0 }];
    if (sql.startsWith('SELECT')) return [[{ ...row }].filter(r => !sql.includes('WHERE hp.setup_token_hash') || args[0] === r.setup_token_hash)];
    if (sql.includes('SET setup_token_hash')) [row.setup_token_hash, row.setup_expires_at] = args;
    else if (sql.includes('UPDATE hod_profiles')) {
      [row.title, row.full_name, row.mobile, row.appointment_date, row.profile_photo_public_id, row.mobile_country_code, row.signature_public_id] = args;
      row.completed_at = 'completed'; row.setup_token_hash = null; row.setup_expires_at = null;
    } else if (sql.includes('UPDATE faculty')) writes.push(args);
    return [{ affectedRows: 1 }];
  };
  const db = { query, getConnection: async () => ({ query,
    beginTransaction: async () => { backup = { ...row }; }, commit: async () => {}, rollback: async () => { Object.assign(row, backup); }, release() {},
  }) };
  return { row, writes, service: createHodProfileService(db, () => time), advance: ms => { time += ms; } };
}

test('seed list contains the HODs with supplied email addresses', () => {
  assert.equal(HOD_ACCOUNTS.length, 11);
  assert.equal(new Set(HOD_ACCOUNTS.map(a => a.username)).size, 11);
  assert.equal(HOD_ACCOUNTS.find(a => a.username === 'HODME').email, 'hodmech@ajiet.edu.in');
  assert.deepEqual(HOD_ACCOUNTS.find(a => a.username === 'HODIS'), { username: 'HODIS', email: 'hodise@ajiet.edu.in', deptCode: 'ISE' });
  assert.deepEqual(HOD_ACCOUNTS.find(a => a.username === 'HODXY'), { username: 'HODXY', email: 'ajieterp@ajiet.edu.in', deptCode: 'TEST' });
  assert.ok(!HOD_ACCOUNTS.some(a => ['HODDUMMY', 'HODVL', 'HODPH', 'HODCH', 'HODMT'].includes(a.username)));
});

test('required profile fields validate while photo and appointment date remain optional', () => {
  assert.deepEqual(validateHodProfile({ ...details, appointmentDate: '' }), { ...details, fullName: 'TEST HOD', appointmentDate: null });
  for (const input of [{ ...details, title: '' }, { ...details, fullName: '' }, { ...details, mobile: '123' }, { ...details, appointmentDate: '2026-02-30' }, { ...details, appointmentDate: '2099-01-01' }]) assert.throws(() => validateHodProfile(input));
  assert.equal(validateHodProfile({ ...details, fullName: '  Test   HOD  ', mobile: '9876543210' }).fullName, 'TEST HOD');
});

test('incomplete profile receives a restricted setup token, not a dashboard token', async () => {
  const f = fixture();
  const result = await f.service.prepareLogin({ username: 'HODDUMMY', role: 'hod' });
  assert.equal(result.requiresProfileCompletion, true);
  assert.equal(result.token, undefined);
  assert.match(result.profileToken, /^[a-f0-9]{64}$/);
  assert.notEqual(result.profileToken, f.row.setup_token_hash);
  assert.equal(result.profile.department, 'ERP Testing Department');
  await assert.rejects(f.service.checkSetup('a'.repeat(64)));
  assert.equal((await f.service.checkSetup(result.profileToken)).faculty_id, 'HODDUMMY');
});

test('setup grants expire and cannot bypass first login, role or inactive-account restrictions', async () => {
  const f = fixture();
  const result = await f.service.prepareLogin({ username: 'HODDUMMY' });
  f.advance(30 * 60 * 1000);
  await assert.rejects(f.service.checkSetup(result.profileToken), /expired/);
  for (const field of ['is_hod', 'is_active', 'is_first_login']) {
    const g = fixture(); g.row[field] = field === 'is_first_login';
    await assert.rejects(g.service.prepareLogin({ username: 'HODDUMMY' }), /active HOD/);
  }
});

test('profile save consumes the setup grant and preserves official email and department', async () => {
  const f = fixture(); const { profileToken } = await f.service.prepareLogin({ username: 'HODDUMMY' });
  const result = await f.service.complete(profileToken, { ...details, email: 'attacker@example.com', deptCode: 'CSE' }, null);
  assert.equal(result.token, undefined);
  assert.match(result.message, /log in/);
  assert.equal(f.row.dept_code, 'TEST'); assert.equal(f.row.email, 'ic@ajiet.edu.in');
  assert.equal(f.row.profile_photo_public_id, null);
  assert.equal(f.writes[0][0], 'Dr. TEST HOD');
  await assert.rejects(f.service.complete(profileToken, details, null));
  const next = await f.service.prepareLogin({ username: 'HODDUMMY', role: 'hod', id: 'HODDUMMY' });
  assert.equal(next.requiresProfileCompletion, undefined);
  assert.equal(next.user.name, 'Dr. TEST HOD');
});

test('phone validation matches signup forms for India and international calling codes', () => {
  assert.equal(validateHodProfile({ ...details, fullName: 'SomeOne' }).fullName, 'SOMEONE');
  assert.equal(validateHodProfile({ ...details, mobileCountryCode: '+44', mobile: '2071234567' }).mobileCountryCode, '+44');
  for (const input of [{ ...details, mobile: '123456789' }, { ...details, mobile: '12345678901' }, { ...details, mobile: '+919876543210' }, { ...details, mobileCountryCode: '+99999' }, { ...details, mobileCountryCode: '+44', mobile: '12345' }, { ...details, mobileCountryCode: '+44', mobile: '12345678901234' }, { ...details, fullName: 'SOME123' }]) assert.throws(() => validateHodProfile(input));
});

test('photo and signature public IDs and country code persist alongside profile details', async () => {
  const f = fixture(); const { profileToken } = await f.service.prepareLogin({ username: 'HODDUMMY' });
  await f.service.complete(profileToken, { ...details, mobileCountryCode: '+44', mobile: '2071234567' }, 'hod/photo/id', 'hod/signature/id');
  assert.equal(f.row.profile_photo_public_id, 'hod/photo/id');
  assert.equal(f.row.signature_public_id, 'hod/signature/id');
  assert.equal(f.row.mobile_country_code, '+44');
  assert.equal(f.writes[0][1], '+44 2071234567');
});
