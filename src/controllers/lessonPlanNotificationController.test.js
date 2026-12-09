const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
function fixture() {
  const calls = [], exports = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'lessonPlanNotificationController.js'), 'utf8'), { exports, console, require: () => ({ notifications: async id => { calls.push(id); return { notifications: [], unreadCount: 0 }; }, readNotification: async (...args) => calls.push(args) }) });
  const res = { code: 200, set() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  return { calls, exports, res };
}
test('students and HOD cannot read or mark faculty approval notifications', async () => {
  for (const role of ['student', 'hod']) for (const operation of ['list', 'read']) {
    const f = fixture(); await f.exports[operation]({ user: { role }, params: { id: 1 } }, f.res);
    assert.equal(f.res.code, 403); assert.equal(f.calls.length, 0);
  }
});
test('notification owner is the faculty from authentication, never the supplied query', async () => {
  const f = fixture(); await f.exports.list({ user: { role: 'faculty', username: 'ec0001' }, query: { faculty_id: 'EC9999' } }, f.res);
  assert.equal(f.calls[0], 'EC0001');
  await f.exports.read({ user: { role: 'faculty', username: 'EC0001' }, params: { id: 3 }, body: { faculty_id: 'EC9999' } }, f.res);
  assert.deepEqual(Array.from(f.calls[1]), ['EC0001', 3]);
});
