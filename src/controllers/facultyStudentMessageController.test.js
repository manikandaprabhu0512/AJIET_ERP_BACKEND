const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
function fixture() {
  const calls = [];
  const service = Object.fromEntries(['classes', 'students', 'send', 'sent', 'inbox', 'read'].map(name => [name, async (...args) => { calls.push([name, ...args]); return name === 'send' ? { id: 1, recipientCount: 2 } : []; }]));
  const exports = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'facultyStudentMessageController.js'), 'utf8'), { exports, require: name => name === '../config/db' ? {} : { createFacultyStudentMessages: () => service }, console: { error() {} } });
  return { exports, calls };
}
function response() { return { code: 200, set() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } }; }

test('students and HOD cannot send messages or read faculty history', async () => {
  for (const role of ['student', 'hod', undefined]) for (const operation of ['send', 'sent', 'classes', 'roster']) {
    const f = fixture(), res = response();
    await f.exports[operation]({ user: { role, id: 10, username: 'OTHER' }, params: { allocation_id: 1 }, body: {} }, res);
    assert.equal(res.code, 403); assert.equal(f.calls.length, 0);
  }
});

test('faculty and HOD cannot read student inboxes or change read state', async () => {
  for (const role of ['faculty', 'hod']) for (const operation of ['inbox', 'read']) {
    const f = fixture(), res = response();
    await f.exports[operation]({ user: { role, id: 10, username: 'EC0001' }, params: { message_id: 1 } }, res);
    assert.equal(res.code, 403); assert.equal(f.calls.length, 0);
  }
});

test('sender identity comes from authentication and cannot be forged in the payload', async () => {
  const f = fixture(), res = response();
  await f.exports.send({ user: { role: 'faculty', username: 'ec0001' }, params: {}, body: { facultyId: 'EC9999' } }, res);
  assert.equal(res.code, 201); assert.equal(f.calls[0][1], 'EC0001');
});

test('legacy identity URLs cannot retrieve another user inbox or sent history', async () => {
  for (const [operation, user, params] of [
    ['sent', { role: 'faculty', username: 'EC0001' }, { faculty_id: 'EC0002' }],
    ['inbox', { role: 'student', username: '4JK25EC001', id: 10 }, { usn: '4JK25EC002' }],
    ['read', { role: 'student', username: '4JK25EC001', id: 10 }, { usn: '4JK25EC002', message_id: 1 }],
  ]) {
    const f = fixture(), res = response(); await f.exports[operation]({ user, params }, res);
    assert.equal(res.code, 403); assert.equal(f.calls.length, 0);
  }
});

test('student inbox identity is the authenticated numeric user ID', async () => {
  const f = fixture(), res = response();
  await f.exports.inbox({ user: { role: 'student', username: '4JK25EC001', id: 10 }, params: {}, query: { usn: '4JK25EC002' } }, res);
  assert.equal(res.code, 200); assert.equal(f.calls[0][1], 10);
});

test('allotment creation is HOD-only, department-scoped and stamps the authenticated creator', async () => {
  for (const [role, requested, allowed] of [['faculty', 'EC', false], ['hod', 'CSE', false], ['hod', 'EC', true]]) {
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../middleware/requireHodAllotment.js'), 'utf8'), { module, require: () => ({ query: async () => [[{ dept_code: 'EC' }]] }), console });
    const req = { user: { role, username: 'HODECE' }, body: { deptCode: requested, allocatedBy: 'SPOOF' } }, res = response(); let next = false;
    await module.exports(req, res, () => { next = true; });
    assert.equal(next, allowed);
    if (allowed) assert.equal(req.body.allocatedBy, 'HODECE'); else assert.equal(res.code, 403);
  }
});
