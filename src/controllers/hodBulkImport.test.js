const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setupController() {
  const subjects = [];
  const allotments = [];
  let nextSubjectId = 1;
  let nextAllotmentId = 1;

  const queryRunner = async (sql, params = []) => {
    if (sql.includes('SHOW COLUMNS FROM curriculum_subjects')) {
      return [[{ Type: 'varchar(30)' }]];
    }
    if (sql.includes('SELECT dept_code FROM faculty')) {
      return [[{ dept_code: 'EC' }]];
    }
    if (sql.includes('INSERT INTO curriculum_schemes')) {
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('SELECT COALESCE(MAX(subject_number), 0) + 1 AS nextNumber')) {
      const matching = subjects.filter(
        (s) =>
          s.dept_code === params[0] &&
          s.scheme_year === params[1] &&
          Number(s.semester) === Number(params[2]),
      );
      const maxNum = matching.reduce((m, s) => Math.max(m, s.subject_number), 0);
      return [[{ nextNumber: maxNum + 1 }]];
    }
    if (sql.includes('WHERE UPPER(subject_code) = ?')) {
      const found = subjects.find((s) => s.subject_code.toUpperCase() === params[0]);
      return [found ? [found] : []];
    }
    if (sql.includes('INSERT INTO curriculum_subjects')) {
      const record = {
        id: nextSubjectId++,
        dept_code: params[0],
        scheme_year: params[1],
        semester: Number(params[2]),
        subject_number: Number(params[3]),
        subject_code: params[4],
        subject_name: params[5],
        subject_category: params[6],
        teaching_hours: params[7],
        credits: Number(params[8]),
      };
      subjects.push(record);
      return [{ insertId: record.id }];
    }
    if (sql.includes('UPDATE curriculum_subjects')) {
      const target = subjects.find((s) => s.id === Number(params[7]));
      if (target) {
        target.scheme_year = params[0];
        target.semester = Number(params[1]);
        target.subject_number = Number(params[2]);
        target.subject_name = params[3];
        target.subject_category = params[4];
        target.teaching_hours = params[5];
        target.credits = Number(params[6]);
      }
      return [{ affectedRows: target ? 1 : 0 }];
    }
    if (sql.includes('FROM curriculum_subjects') && sql.includes('WHERE dept_code = ?')) {
      return [subjects.filter((s) => s.dept_code === params[0])];
    }
    if (sql.includes('FROM faculty_profiles fp')) {
      const facultyId = params[1];
      if (facultyId === 'EC0001') {
        return [[{ faculty_id: 'EC0001', name: 'Mr. Nikhil', dept_code: 'EC' }]];
      }
      return [[]];
    }
    if (sql.includes('INSERT INTO curriculum_subject_allotments')) {
      const existing = allotments.find(
        (a) =>
          a.dept_code === params[0] &&
          a.curriculum_subject_id === params[1] &&
          a.faculty_id === params[2] &&
          a.academic_year === params[3] &&
          a.section === params[4],
      );
      if (!existing) {
        allotments.push({
          id: nextAllotmentId++,
          dept_code: params[0],
          curriculum_subject_id: params[1],
          faculty_id: params[2],
          academic_year: params[3],
          section: params[4],
          allocated_by: params[5],
        });
      }
      return [{ affectedRows: 1 }];
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  };

  const connection = {
    query: queryRunner,
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
  };

  const db = {
    query: queryRunner,
    getConnection: async () => connection,
  };

  const filePath = path.join(__dirname, 'academicController.js');
  const code = fs.readFileSync(filePath, 'utf8');
  const mod = { exports: {} };
  const fn = vm.runInNewContext(
    `(function(exports, require, module, __filename, __dirname) {\n${code}\n})`,
    {
      console,
      Buffer,
      setTimeout,
      clearTimeout,
      Date,
      Number,
      String,
      Boolean,
      Array,
      Object,
      Set,
      Map,
      Promise,
    },
  );
  fn(
    mod.exports,
    (id) => {
      if (id === '../config/db') return db;
      if (id === '../services/attendanceWindow') return require('../services/attendanceWindow');
      if (id === '../models/ensureFacultyIaExternalColumn') return async () => {};
      if (id === '../services/departmentScope') return require('../services/departmentScope');
      return require(id);
    },
    mod,
    filePath,
    __dirname,
  );
  return { ctrl: mod.exports, subjects, allotments };
}

function makeRes() {
  const out = { statusCode: 200, body: null };
  return {
    out,
    status: (code) => {
      out.statusCode = code;
      return { json: (data) => { out.body = data; return out; } };
    },
    json: (data) => { out.body = data; return out; },
  };
}

test('bulkImportCurriculumSubjects imports valid schemas and reports invalid rows', async () => {
  const { ctrl, subjects } = setupController();
  const res = makeRes();

  await ctrl.bulkImportCurriculumSubjects(
    {
      user: { username: 'HOD_EC', role: 'hod' },
      body: {
        deptCode: 'EC',
        rows: [
          {
            rowNumber: 2,
            schemeYear: '25',
            semester: 3,
            subjectCode: '25EC31',
            subjectName: 'Analog Circuits',
            subjectCategory: 'PCC',
            teachingHours: '3:0:2:0',
            credits: 4,
          },
          {
            rowNumber: 3,
            schemeYear: '25',
            semester: 3,
            subjectCode: '25BAD',
            subjectName: 'Invalid LTPS',
            subjectCategory: 'PCC',
            teachingHours: '40',
            credits: 3,
          },
        ],
      },
    },
    res,
  );

  assert.equal(res.out.statusCode, 201);
  assert.equal(res.out.body.summary.inserted, 1);
  assert.equal(res.out.body.summary.failed, 1);
  assert.equal(subjects.length, 1);
  assert.equal(subjects[0].subject_code, '25EC31');
});

test('bulkCreateSubjectAllotments maps subject codes & faculty IDs and skips missing references', async () => {
  const { ctrl, subjects, allotments } = setupController();
  subjects.push({
    id: 10,
    dept_code: 'EC',
    scheme_year: '25',
    semester: 3,
    subject_number: 1,
    subject_code: '25EC31',
    subject_name: 'Analog Circuits',
    subject_category: 'PCC',
    teaching_hours: '3:0:2:0',
    credits: 4,
  });

  const res = makeRes();
  await ctrl.bulkCreateSubjectAllotments(
    {
      user: { username: 'HOD_EC', role: 'hod' },
      body: {
        deptCode: 'EC',
        allocatedBy: 'HOD_EC',
        rows: [
          {
            rowNumber: 2,
            academicYear: '2026-27',
            facultyId: 'EC0001',
            schemeYear: '25',
            semester: 3,
            section: 'Section A',
            subjectCode: '25EC31',
          },
          {
            rowNumber: 3,
            academicYear: '2026-27',
            facultyId: 'NOPE99',
            schemeYear: '25',
            semester: 3,
            section: 'Section A',
            subjectCode: '25EC31',
          },
        ],
      },
    },
    res,
  );

  assert.equal(res.out.statusCode, 201);
  assert.equal(res.out.body.summary.saved, 1);
  assert.equal(res.out.body.summary.failed, 1);
  assert.equal(allotments.length, 1);
  assert.equal(allotments[0].curriculum_subject_id, 10);
});
