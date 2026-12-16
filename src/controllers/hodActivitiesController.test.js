const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup() {
  const calls = [];
  const db = { query: async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes('f.is_hod = TRUE')) return [[{ dept_code: 'EC', dept_name: 'Electronics & Communication Engineering' }]];
    if (sql.includes('SELECT COUNT(*)')) return [[{ total: 1 }]];
    if (sql.includes('SELECT a.certificate_url')) {
      if (params[0] === 555) return [[{ certificate_url: 'local/student/certificates/proof.pdf' }]];
      return [[]];
    }
    if (sql.includes('SELECT DISTINCT')) return [[]];
    if (sql.includes('faculty_publications')) return [[{ id: 1, faculty_id: 'EC0001', faculty_name: 'Test Faculty', title_of_paper: 'Test Paper', academic_year: '2026-27' }]];
    return [[{ id: 2, usn: '4JK25EC001', student_name: 'Test Student', semester: 3, category: 'Hackathons', title: 'Test Hackathon', has_certificate: 1 }]];
  } };
  const exports = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'hodActivitiesController.js'), 'utf8'), {
    exports, console: { error() {} },
    require: (name) => name === '../config/db' ? db : name === '../services/activityCertificates' ? { withCertificateUrl: (row) => row } : require(name),
  });
  const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, set() {} };
  const req = { user: { role: 'hod', username: 'HOD_EC' }, query: {}, params: {} };
  return { ...exports, calls, req, res };
}

test('only HOD accounts may view activities or certificates', async () => {
  for (const method of ['getStudentActivities', 'getFacultyActivities', 'getStudentCertificate']) {
    const app = setup();
    app.req.user.role = 'faculty';
    await app[method](app.req, app.res);
    assert.equal(app.res.code, 403);
    assert.equal(app.calls.length, 0);
  }
});

test('student filtering and pagination keep the authenticated department scope', async () => {
  const app = setup();
  app.req.query = { deptCode: 'CS', semester: '3', category: 'Hackathons', page: '99', perPage: '10', search: '4JK' };
  await app.getStudentActivities(app.req, app.res);
  assert.equal(app.res.code, 200);
  assert.equal(app.res.body.pagination.page, 1);
  assert.equal(app.res.body.records[0].title, 'Test Hackathon');
  const count = app.calls.find(({ sql }) => sql.includes('SELECT COUNT(*)'));
  assert.match(count.sql, /UPPER\(TRIM\(sp.branch\)\) IN/);
  assert.ok(count.params.flat().includes('B.E. IN ELECTRONICS & COMMUNICATION ENGINEERING'));
  assert.equal(count.params.includes('CS'), false);
  const list = app.calls.at(-1);
  assert.deepEqual(Array.from(list.params.slice(-2)), [10, 0]);
  assert.equal(list.sql.includes('a.certificate_url,'), false);
});

test('faculty categories use a fixed table allowlist and department-scoped queries', async () => {
  const app = setup();
  app.req.query = { category: 'publications', academicYear: '2026-27' };
  await app.getFacultyActivities(app.req, app.res);
  assert.equal(app.res.code, 200);
  assert.equal(app.res.body.records[0].ownerName, 'Test Faculty');
  const count = app.calls.find(({ sql }) => sql.includes('SELECT COUNT(*)'));
  assert.match(count.sql, /f.dept_code = \?/);
  assert.equal(count.params[0], 'EC');
  const invalid = setup();
  invalid.req.query.category = 'publications; DROP TABLE faculty';
  await invalid.getFacultyActivities(invalid.req, invalid.res);
  assert.equal(invalid.res.code, 400);
  assert.equal(invalid.calls.length, 1);
});

test('certificate access checks the activity ID together with the HOD department', async () => {
  const app = setup();
  app.req.params.id = '999';
  await app.getStudentCertificate(app.req, app.res);
  assert.equal(app.res.code, 404);
  assert.match(app.calls.at(-1).sql, /a.id = \? AND UPPER\(TRIM\(sp.branch\)\) IN/);
  assert.equal(app.calls.at(-1).params[0], 999);
});

test('certificate access supports PDF certificates and returns isPdf flag', async () => {
  const app = setup();
  app.req.params.id = '555';
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'hodActivitiesController.js'), 'utf8'), {
    exports: app,
    console: { error() {} },
    require: (name) =>
      name === '../config/db'
        ? {
            query: async (sql) => {
              if (sql.includes('f.is_hod = TRUE')) return [[{ dept_code: 'EC', dept_name: 'Electronics & Communication Engineering' }]];
              if (sql.includes('SELECT a.certificate_url')) return [[{ certificate_url: 'local/student/certificates/proof.pdf' }]];
              return [[]];
            },
          }
        : name === '../services/activityCertificates'
          ? {
              withCertificateUrl: (row) => ({
                ...row,
                certificate_public_id: row.certificate_url,
                certificate_is_pdf: true,
                certificate_url: 'http://localhost:5000/api/uploads/file?token=abc',
              }),
            }
          : require(name),
  });
  await app.getStudentCertificate(app.req, app.res);
  assert.equal(app.res.code, 200);
  assert.equal(app.res.body.isPdf, true);
  assert.equal(app.res.body.url, 'http://localhost:5000/api/uploads/file?token=abc');
});

test('rejects invalid pagination and semester values before listing records', async () => {
  for (const query of [{ page: '-1' }, { perPage: '999' }, { semester: '9' }]) {
    const app = setup();
    app.req.query = query;
    await app.getStudentActivities(app.req, app.res);
    assert.equal(app.res.code, 400);
    assert.equal(app.calls.length, 1);
  }
});
