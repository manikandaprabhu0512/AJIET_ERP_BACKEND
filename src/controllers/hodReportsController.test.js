const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup(hod = true) {
  const calls = [];
  const db = { query: async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes('f.is_hod = TRUE')) return [hod ? [{ dept_code: 'EC', dept_name: 'Electronics & Communication Engineering' }] : []];
    return [[]];
  } };
  const exports = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'hodReportsController.js'), 'utf8'), {
    exports, console: { error() {} }, require: (name) => name === '../config/db' ? db : require(name),
  });
  const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, set() {} };
  return { ...exports, calls, res };
}

test('requires a verified HOD account', async () => {
  const app = setup();
  await app.getReport({ user: { role: 'faculty' }, params: { category: 'subjects' }, query: {} }, app.res);
  assert.equal(app.res.code, 403);
  assert.equal(app.calls.length, 0);
  const missing = setup(false);
  await missing.getOptions({ user: { role: 'hod', username: 'UNKNOWN' } }, missing.res);
  assert.equal(missing.res.code, 403);
});

test('department comes from the authenticated HOD, never query parameters', async () => {
  for (const category of ['students', 'faculty', 'subjects', 'allotments']) {
    const app = setup();
    await app.getReport({ user: { role: 'hod', username: 'HOD_EC' }, params: { category }, query: { deptCode: 'CS' } }, app.res);
    assert.equal(app.res.code, 200);
    assert.equal(app.res.body.department.dept_code, 'EC');
    assert.ok(app.calls.slice(1).every(({ params }) => !params.includes('CS')));
    assert.ok(app.calls[1].params.flat().some((value) => String(value).includes('EC') || String(value).includes('ELECTRONICS')));
  }
});

test('validates filters and leaves lesson reports unavailable', async () => {
  for (const query of [{ semester: '9' }, { academicYear: '2026-30' }, { schemeYear: '2026' }]) {
    const app = setup();
    await app.getReport({ user: { role: 'hod', id: 'HOD_EC' }, params: { category: 'subjects' }, query }, app.res);
    assert.equal(app.res.code, 400);
    assert.equal(app.calls.length, 1);
  }
  const app = setup();
  await app.getReport({ user: { role: 'hod', username: 'HOD_EC' }, params: { category: 'lesson-plans' }, query: {} }, app.res);
  assert.equal(app.res.code, 501);
});
