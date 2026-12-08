const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup(duplicate = false, existingSubject = null) {
  const calls = { updates: [] };
  const connection = {
    beginTransaction: async () => {}, commit: async () => { calls.committed = true; }, rollback: async () => { calls.rolledBack = true; }, release() {},
    query: async (sql, values) => {
      if (sql.includes('MAX(subject_number)')) return [[{ nextNumber: 10 }]];
      if (sql.includes('FROM curriculum_subjects') && sql.includes('WHERE id = ?')) {
        return [[existingSubject]];
      }
      if (sql.includes('INSERT INTO curriculum_subjects')) {
        calls.values = values;
        if (duplicate) throw Object.assign(new Error('Duplicate'), { code: 'ER_DUP_ENTRY' });
        return [{ insertId: 100 }];
      }
      if (sql.includes('UPDATE curriculum_subjects')) {
        calls.updates.push(values);
        if (duplicate) throw Object.assign(new Error('Duplicate'), { code: 'ER_DUP_ENTRY' });
        return [{ affectedRows: 1 }];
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
  const body = { deptCode: 'EC', schemeYear: '25', semester: 3, subjectCode: ' custom-101 ', subjectName: 'Custom Subject', subjectCategory: 'PCC', teachingHours: 40, credits: 0 };
  return { create: exports.createCurriculumSubject, update: exports.updateCurriculumSubject, calls, res, body };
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

test('updates an existing curriculum subject and preserves subject_number when scheme and semester stay the same', async () => {
  const existing = {
    id: 12,
    dept_code: 'EC',
    scheme_year: '25',
    semester: 3,
    subject_number: 4,
    subject_code: '25EC31',
    subject_name: 'Old Subject Name',
  };
  const app = setup(false, existing);
  await app.update({ params: { id: '12' }, body: { ...app.body, subjectCode: '25EC31A', subjectName: 'Updated Subject Name', teachingHours: 48, credits: 4 } }, app.res);
  assert.equal(app.res.body.subject.id, 12);
  assert.equal(app.res.body.subject.subject_code, '25EC31A');
  assert.equal(app.res.body.subject.subject_name, 'Updated Subject Name');
  assert.equal(app.res.body.subject.subject_number, 4);
  assert.equal(app.res.body.subject.credits, 4);
  assert.equal(app.calls.committed, true);
});

test('reallocates subject_number when editing schemeYear or semester and returns 404 when missing', async () => {
  const existing = { id: 12, dept_code: 'EC', scheme_year: '25', semester: 3, subject_number: 4, subject_code: '25EC31', subject_name: 'Old' };
  const moved = setup(false, existing);
  await moved.update({ params: { id: '12' }, body: { ...moved.body, semester: 4 } }, moved.res);
  assert.equal(moved.res.body.subject.semester, 4);
  assert.equal(moved.res.body.subject.subject_number, 10);

  const missing = setup(false, null);
  await missing.update({ params: { id: '999' }, body: missing.body }, missing.res);
  assert.equal(missing.res.code, 404);
});
