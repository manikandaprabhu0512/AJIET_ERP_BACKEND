const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup(duplicate = false) {
  const calls = {};
  const connection = {
    beginTransaction: async () => {}, commit: async () => { calls.committed = true; }, rollback: async () => { calls.rolledBack = true; }, release() {},
    query: async (sql, values) => {
      if (sql.includes('MAX(subject_number)')) return [[{ nextNumber: 10 }]];
      if (sql.includes('INSERT INTO curriculum_subjects')) {
        calls.values = values;
        if (duplicate) throw Object.assign(new Error('Duplicate'), { code: 'ER_DUP_ENTRY' });
        return [{ insertId: 100 }];
      }
      return [{}];
    },
  };
  const exports = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'academicController.js'), 'utf8'), {
    exports, console: { error() {} },
    require: (name) => name === '../config/db' ? { getConnection: async () => connection } : {},
  });
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  const body = { deptCode: 'EC', schemeYear: '25', semester: 3, subjectCode: ' custom-101 ', subjectName: 'Custom Subject', subjectCategory: 'PCC', teachingHours: '3:0:2:0', credits: 0 };
  return { create: exports.createCurriculumSubject, calls, res, body };
}

test('saves a manual code without deriving it from department, scheme, or semester', async () => {
  const app = setup();
  await app.create({ body: app.body }, app.res);
  assert.equal(app.res.code, 201);
  assert.equal(app.res.body.subject.subject_code, 'CUSTOM-101');
  assert.equal(app.calls.values[4], 'CUSTOM-101');
  assert.equal(app.res.body.subject.subject_number, 10);
  assert.equal(app.calls.committed, true);
});

test('subject number is not required and supplied ordering is ignored', async () => {
  const app = setup();
  await app.create({ body: { ...app.body, subjectNumber: 1 } }, app.res);
  assert.equal(app.res.code, 201);
  assert.equal(app.calls.values[3], 10);
});

test('rejects missing, oversized or invalid codes without inserting', async () => {
  for (const subjectCode of ['', ' ', 'X'.repeat(21), 'bad code', '<script>']) {
    const app = setup();
    await app.create({ body: { ...app.body, subjectCode } }, app.res);
    assert.equal(app.res.code, 400);
    assert.equal(app.calls.values, undefined);
  }
});

test('duplicates return a clear error and roll back the transaction', async () => {
  const app = setup(true);
  await app.create({ body: app.body }, app.res);
  assert.equal(app.res.code, 409);
  assert.match(app.res.body.message, /subject code already exists/);
  assert.equal(app.calls.rolledBack, true);
});

test('normalizes L:T:P:S ratio spacing and rejects invalid teaching hours formats', async () => {
  const valid = setup();
  await valid.create({ body: { ...valid.body, teachingHours: ' 3 : 0 : 2 : 0 ' } }, valid.res);
  assert.equal(valid.res.code, 201);
  assert.equal(valid.res.body.subject.teaching_hours, '3:0:2:0');
  assert.equal(valid.calls.values[7], '3:0:2:0');

  for (const teachingHours of ['', '40', '3:0:2', '0:0:0:0', '3:0:-1:0', 'L:T:P:S']) {
    const invalid = setup();
    await invalid.create({ body: { ...invalid.body, teachingHours } }, invalid.res);
    assert.equal(invalid.res.code, 400);
    assert.match(invalid.res.body.message, /L:T:P:S/);
    assert.equal(invalid.calls.values, undefined);
  }
});
