const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { RegistrationImageError } = require('../services/registrationImages');
const { requireFaculty } = require('../middleware/timetableUpload');

function setup({ fail = false } = {}) {
  const calls = { deleted: [], keys: [] };
  let row = { public_id: 'old', resource_type: 'image', academic_year: '2026-27', semester: 'Odd', file_name: 'old.png' };
  const connection = {
    beginTransaction: async () => {}, commit: async () => { calls.committed = true; }, rollback: async () => { calls.rolledBack = true; }, release() {},
    query: async (sql, values) => {
      if (sql.includes('FROM users')) return [[{ id: 20 }]];
      if (sql.includes('INSERT INTO')) {
        if (fail) throw new Error('Insert failed');
        row = { public_id: values[3], resource_type: values[4], academic_year: values[1], semester: values[2], file_name: values[5], mime_type: values[6] };
        return [{}];
      }
      calls.keys.push(values);
      return [[row]];
    },
  };
  const db = { getConnection: async () => connection, query: async (sql, values) => { calls.keys.push(values); return [[row]]; } };
  const files = {
    uploadTimetable: async (file, id) => { calls.owner = id; return { publicId: 'new', resourceType: 'raw' }; },
    timetableUrl: (asset) => `signed:${asset.publicId}`,
    deleteTimetable: async (asset) => { calls.deleted.push(asset.publicId); },
  };
  const exports = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'facultyTimetableController.js'), 'utf8'), {
    exports, console: { error() {}, warn() {} },
    require: (name) => name === '../config/db' ? db : name === '../services/timetableFiles' ? files : { RegistrationImageError },
  });
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, set() {} };
  const req = { user: { id: 20, role: 'faculty' }, body: { academicYear: '2026-27', semester: 'Odd', userId: 999 },
    file: { originalname: 'new.pdf', mimetype: 'application/pdf', buffer: Buffer.from('%PDF-1.4') } };
  return { ...exports, calls, req, res };
}

test('saves and reloads timetable for the authenticated owner, replacing the old asset', async () => {
  const app = setup();
  await app.saveTimetable(app.req, app.res);
  assert.equal(app.res.code, 201);
  assert.equal(app.calls.owner, 20);
  assert.equal(app.calls.committed, true);
  assert.deepEqual(app.calls.deleted, ['old']);
  assert.equal(app.res.body.timetable.fileName, 'new.pdf');
  assert.equal(app.res.body.timetable.mimeType, 'application/pdf');
  await app.getTimetable({ user: { id: 20 }, query: app.req.body }, app.res);
  assert.equal(app.res.body.timetable.url, 'signed:new');
  assert.ok(app.calls.keys.every((key) => key[0] === 20));
});

test('rolls back a failed replacement and deletes only the uncommitted new upload', async () => {
  const app = setup({ fail: true });
  await app.saveTimetable(app.req, app.res);
  assert.equal(app.res.code, 500);
  assert.equal(app.calls.rolledBack, true);
  assert.deepEqual(app.calls.deleted, ['new']);
});

test('rejects invalid year and semester before uploading', async () => {
  for (const selection of [{ academicYear: '2026-29', semester: 'Odd' }, { academicYear: '2026-27', semester: '3' }]) {
    const app = setup();
    app.req.body = selection;
    await app.saveTimetable(app.req, app.res);
    assert.equal(app.res.code, 400);
    assert.equal(app.calls.owner, undefined);
  }
});

test('requires faculty ownership and a current numeric-user session', () => {
  for (const user of [{ id: 20, role: 'student' }, { id: 'EC0001', role: 'faculty' }]) {
    const app = setup();
    let next = false;
    requireFaculty({ user }, app.res, () => { next = true; });
    assert.equal(next, false);
    assert.ok([401, 403].includes(app.res.code));
  }
});

test('auto-creates faculty_timetables table and retries when table is missing', async () => {
  let tableCreated = false;
  const db = {
    getConnection: async () => ({
      beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {},
      query: async () => [[{}]],
    }),
    query: async (sql) => {
      if (sql.includes('CREATE TABLE IF NOT EXISTS faculty_timetables')) {
        tableCreated = true;
        return [{}];
      }
      if (!tableCreated) {
        const err = new Error("Table 'faculty_timetables' doesn't exist");
        err.code = 'ER_NO_SUCH_TABLE';
        throw err;
      }
      return [[undefined]];
    },
  };
  const exports = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'facultyTimetableController.js'), 'utf8'), {
    exports, console: { error() {}, warn() {} },
    require: (name) => name === '../config/db' ? db : name === '../services/timetableFiles' ? { timetableUrl: () => '' } : { RegistrationImageError },
  });
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, set() {} };
  await exports.getTimetable({ user: { id: 20 }, query: { academicYear: '2026-27', semester: 'Odd' } }, res);
  assert.equal(tableCreated, true);
  assert.equal(res.body.timetable, null);
});
