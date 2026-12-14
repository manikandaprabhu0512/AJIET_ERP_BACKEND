const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function buildController() {
  const rows = [];
  const db = {
    query: async (sql, params) => {
      if (sql.includes('CREATE TABLE IF NOT EXISTS faculty_subject_resources')) return [[]];
      if (sql.includes('INSERT INTO faculty_subject_resources')) {
        const id = rows.length + 1;
        rows.push({
          id,
          allocation_id: params[0],
          faculty_id: params[1],
          subject_code: params[2],
          academic_year: params[3],
          semester: params[4],
          section: params[5],
          category: params[6],
          title: params[7],
          sub_label: params[8],
          description: params[9],
          file_name: params[10],
          mime_type: params[11],
          file_size: params[12],
          file_data: params[13],
          created_at: '2026-12-11T06:00:00Z',
        });
        return [{ insertId: id }];
      }
      if (sql.includes('SELECT id, allocation_id')) {
        if (sql.includes('WHERE id = ?')) return [rows.filter((r) => r.id === params[0])];
        return [rows.filter((r) => r.faculty_id === params[0] && r.subject_code === params[1] && (!params[2] || r.category === params[2]))];
      }
      if (sql.includes('SELECT faculty_id, file_name')) {
        const hit = rows.find((r) => r.id === params[0]);
        return [hit ? [hit] : []];
      }
      if (sql.includes('SELECT faculty_id FROM faculty_subject_resources')) {
        const hit = rows.find((r) => r.id === params[0]);
        return [hit ? [{ faculty_id: hit.faculty_id }] : []];
      }
      if (sql.startsWith('DELETE FROM faculty_subject_resources')) {
        const idx = rows.findIndex((r) => r.id === params[0]);
        if (idx >= 0) rows.splice(idx, 1);
        return [{ affectedRows: 1 }];
      }
      return [[]];
    },
  };

  const exports = {};
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, 'facultySubjectResourcesController.js'), 'utf8'),
    { exports, Buffer, require: (name) => (name === '../config/db' ? db : require(name)), console },
  );
  return { exports };
}

function makeRes() {
  return {
    code: 200,
    body: null,
    status(c) { this.code = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

test('subject resources support uploading, listing without heavy data, viewing file, and deleting', async () => {
  const { exports } = buildController();
  const samplePdf = 'data:application/pdf;base64,JVBERi0xLjQK';
  const sampleDocx = 'data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,' + fs.readFileSync(path.join(__dirname,'../../templates/ia/questionPaper.docx')).toString('base64');

  const badCat = makeRes();
  await exports.addSubjectResource({
    user: { role: 'faculty', username: 'EC0001' },
    body: {
      subjectCode: '25EC31',
      category: 'invalid_category',
      title: 'Test',
      fileName: 'ia1.docx',
      fileData: samplePdf,
    },
  }, badCat);
  assert.equal(badCat.code, 400);

  const created = makeRes();
  await exports.addSubjectResource({
    user: { role: 'faculty', username: 'EC0001' },
    body: {
      allocationId: '12',
      subjectCode: '25EC31',
      academicYear: '2026-27',
      semester: '3',
      section: 'Section A',
      category: 'ia_question_papers',
      title: 'IA 1 Question Paper',
      subLabel: 'IA 1',
      fileName: 'ia1.docx',
      fileSize: 1200,
      fileData: sampleDocx,
    },
  }, created);
  assert.equal(created.code, 201);
  assert.equal(created.body.resource.title, 'IA 1 Question Paper');
  assert.equal(created.body.resource.fileData, undefined);

  const listed = makeRes();
  await exports.listSubjectResources({
    user: { role: 'faculty', username: 'EC0001' },
    query: { subjectCode: '25EC31', category: 'ia_question_papers' },
  }, listed);
  assert.equal(listed.code, 200);
  assert.equal(listed.body.resources.length, 1);

  const denied = makeRes();
  await exports.getSubjectResourceFile({
    user: { role: 'faculty', username: 'EC0099' },
    params: { id: '1' },
  }, denied);
  assert.equal(denied.code, 403);

  const fileRes = makeRes();
  await exports.getSubjectResourceFile({
    user: { role: 'faculty', username: 'EC0001' },
    params: { id: '1' },
  }, fileRes);
  assert.equal(fileRes.code, 200);
  assert.equal(fileRes.body.fileName, 'ia1.docx');
  assert.equal(fileRes.body.fileData, sampleDocx);

  const delRes = makeRes();
  await exports.deleteSubjectResource({
    user: { role: 'faculty', username: 'EC0001' },
    params: { id: '1' },
  }, delRes);
  assert.equal(delRes.code, 200);
});
