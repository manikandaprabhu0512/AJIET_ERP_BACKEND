const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function fixture(subject = { subject_name: 'Computer Networks', subject_category: 'PCC' }) {
  const queries = [], generations = [], exports = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'theoryLessonController.js'), 'utf8'), {
    exports, console,
    require: name => name === '../config/db' ? { query: async (sql, params) => { queries.push(params); return [[subject].filter(Boolean)]; } }
      : name === '../services/cisWorkflow' ? { getCisWorkflow: () => ({ saveSource: async () => {} }) }
      : name === '../services/lessonPlanApprovalService' ? { assertEditable: async () => {} }
      : { generateTheoryPlan: async input => { generations.push(input); return { entries: [], provider: 'openai' }; } },
  });
  const res = { code: 200, set() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  return { generate: exports.generate, queries, generations, res };
}
const req = { user: { role: 'faculty', username: 'ec0001' }, body: { allocationId: '3', totalHours: '40', facultyId: 'EC9999' }, file: {} };

test('faculty identity and course name come from authenticated allocation, not supplied values', async () => {
  const f = fixture(); await f.generate(req, f.res);
  assert.equal(f.res.code, 200);
  assert.deepEqual(Array.from(f.queries[0]), [3, 'EC0001']);
  assert.equal(f.generations[0].subjectName, 'Computer Networks');
  assert.equal(f.generations[0].totalHours, 40);
});
test('other roles and unallocated or lab-only subjects cannot invoke OpenAI', async () => {
  for (const role of ['student', 'hod']) {
    const f = fixture(); await f.generate({ ...req, user: { role } }, f.res);
    assert.equal(f.res.code, 403); assert.equal(f.generations.length, 0);
  }
  for (const subject of [null, { subject_name: 'Lab', subject_category: 'LAB' }]) {
    const f = fixture(subject); await f.generate(req, f.res);
    assert.ok([400, 403].includes(f.res.code)); assert.equal(f.generations.length, 0);
  }
});
test('invalid allocation and fractional hours are rejected before database or provider calls', async () => {
  for (const body of [{ allocationId: 0, totalHours: 40 }, { allocationId: 3, totalHours: 40.2 }]) {
    const f = fixture(); await f.generate({ ...req, body }, f.res);
    assert.equal(f.res.code, 400); assert.equal(f.queries.length, 0);
  }
});

test('HTTP multipart upload passes the syllabus through and rejects missing or unsupported files', async () => {
  const express = require('express');
  const { requireFaculty } = require('../middleware/timetableUpload');
  const upload = require('../middleware/syllabusUpload');
  const f = fixture(), app = express();
  app.post('/generate', (req, res, next) => { req.user = { ...reqUser, role: req.headers['x-test-role'] || 'faculty' }; next(); }, requireFaculty, upload, f.generate);
  const reqUser = { role: 'faculty', id: 1, username: 'EC0001' };
  const server = await new Promise(resolve => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); });
  try {
    for (const [name, role, expected] of [['syllabus.txt', 'faculty', 200], ['syllabus.docx', 'faculty', 400], [null, 'faculty', 400], ['syllabus.txt', 'student', 403]]) {
      const body = new FormData();
      body.append('allocationId', '3'); body.append('totalHours', '40');
      if (name) body.append('syllabus', new Blob(['module syllabus']), name);
      const response = await fetch(`http://127.0.0.1:${server.address().port}/generate`, { method: 'POST', headers: { 'x-test-role': role }, body });
      assert.equal(response.status, expected);
      await response.json();
    }
    assert.equal(f.generations.length, 1);
    assert.equal(f.generations[0].file.buffer.toString(), 'module syllabus');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
