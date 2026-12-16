const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const departmentScope = require('../services/departmentScope');

function loadController() {
  const rows = [];
  let nextId = 1;

  const db = {
    query: async (sql, params = []) => {
      if (sql.includes('CREATE TABLE IF NOT EXISTS faculty_leave_requests')) {
        return [{ warningStatus: 0 }];
      }
      if (sql.includes('FROM faculty_profiles fp') && sql.includes('UPPER(fp.faculty_id) <> ?')) {
        return [[
          {
            faculty_id: 'EC0002',
            name: 'Dr. Ananya Rao',
            designation: 'Associate Professor',
            department: 'Electronics & Communication Engineering',
          },
        ]];
      }
      if (sql.includes('FROM faculty_profiles fp')) {
        return [[{
          faculty_id: params[0],
          full_name: 'Mr. Nikhil',
          department: 'Electronics & Communication Engineering',
        }]];
      }
      if (sql.includes('FROM faculty f') && sql.includes('is_hod = FALSE')) {
        return [[
          {
            faculty_id: 'EC001',
            name: 'Dr. Prasanna Kumar',
            designation: 'Professor',
            department: 'Electronics & Communication Engineering',
          },
          {
            faculty_id: 'EC0002',
            name: 'Dr. Ananya Rao',
            designation: 'Associate Professor',
            department: 'Electronics & Communication Engineering',
          },
        ]];
      }
      if (sql.includes('FROM faculty f') && sql.includes('f.is_hod = TRUE')) {
        if (params[0] === 'HOD_CS') {
          return [[{
            faculty_id: 'HOD_CS',
            dept_code: 'CS',
            dept_name: 'Computer Science & Engineering',
          }]];
        }
        return [[{
          faculty_id: 'HOD_EC',
          dept_code: 'EC',
          dept_name: 'Electronics & Communication Engineering',
        }]];
      }
      if (sql.includes('FROM faculty f')) {
        return [[{
          faculty_id: params[0],
          name: 'Mr. Nikhil',
          dept_code: 'EC',
          dept_name: 'Electronics & Communication Engineering',
        }]];
      }
      if (sql.includes('SELECT dept_code, dept_name FROM departments')) {
        return [[
          { dept_code: 'EC', dept_name: 'Electronics & Communication Engineering' },
          { dept_code: 'CS', dept_name: 'Computer Science & Engineering' },
        ]];
      }
      if (sql.includes('INSERT INTO faculty_leave_requests')) {
        const record = {
          id: nextId++,
          faculty_id: params[0],
          faculty_name: params[1],
          dept_code: params[2],
          department: params[3],
          leave_type: params[4],
          from_date: params[5],
          to_date: params[6],
          number_of_days: params[7],
          reason: params[8],
          alternate_arrangement: params[9],
          status: 'Pending',
          reviewed_by: '',
          reviewed_at: null,
          created_at: '2026-12-15T05:00:00.000Z',
        };
        rows.push(record);
        return [{ insertId: record.id }];
      }
      if (sql.includes('FROM faculty_leave_requests') && sql.includes('WHERE id = ?')) {
        const found = rows.find((r) => r.id === Number(params[0]));
        return [found ? [found] : []];
      }
      if (sql.includes('UPDATE faculty_leave_requests')) {
        const target = rows.find((r) => r.id === Number(params[2]));
        if (target) {
          target.status = params[0];
          target.reviewed_by = params[1];
          target.reviewed_at = '2026-12-15T05:10:00.000Z';
        }
        return [{ affectedRows: target ? 1 : 0 }];
      }
      if (sql.includes('FROM faculty_leave_requests') && sql.includes('WHERE UPPER(faculty_id) = ?')) {
        return [rows.filter((r) => r.faculty_id.toUpperCase() === params[0]).reverse()];
      }
      if (sql.includes('FROM faculty_leave_requests') && sql.includes('UPPER(TRIM(dept_code)) = ?')) {
        return [rows.filter((r) => r.dept_code === params[0] || params[1].includes(r.department.toUpperCase()))];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const filePath = path.join(__dirname, 'facultyLeaveController.js');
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
      Promise,
    },
  );
  fn(
    mod.exports,
    (id) => {
      if (id === '../config/db') return db;
      if (id === '../services/departmentScope') return departmentScope;
      return require(id);
    },
    mod,
    filePath,
    __dirname,
  );
  return mod.exports;
}

function makeRes() {
  const out = { statusCode: 200, headers: {}, body: null };
  return {
    out,
    set: (k, v) => { out.headers[k] = v; },
    status: (code) => {
      out.statusCode = code;
      return {
        json: (payload) => { out.body = payload; return out; },
      };
    },
    json: (payload) => { out.body = payload; return out; },
  };
}

test('faculty submits leave, HOD reviews it, and status reflects for faculty', async () => {
  const ctrl = loadController();

  // 1. Faculty submits leave (testing string faculty ID payload)
  const submitRes = makeRes();
  await ctrl.createFacultyLeave(
    {
      user: { id: 'FAC_EC_01', username: 'FAC_EC_01', role: 'faculty' },
      body: {
        leaveType: 'Casual Leave',
        fromDate: '2026-12-20',
        toDate: '2026-12-21',
        numberOfDays: 2,
        reason: 'Attending family ceremony',
        alternateArrangement: 'Prof. Anita',
      },
    },
    submitRes,
  );
  assert.equal(submitRes.out.statusCode, 201);
  assert.equal(submitRes.out.body.leaveRequest.status, 'Pending');
  assert.equal(submitRes.out.body.leaveRequest.deptCode, 'EC');

  const leaveId = submitRes.out.body.leaveRequest.id;

  // 2. HOD lists pending department leaves
  const hodListRes = makeRes();
  await ctrl.listHodLeaves(
    { user: { username: 'HOD_EC', role: 'hod' } },
    hodListRes,
  );
  assert.equal(hodListRes.out.statusCode, 200);
  assert.equal(hodListRes.out.body.leaveRequests.length, 1);
  assert.equal(hodListRes.out.body.leaveRequests[0].facultyName, 'Mr. Nikhil');

  // 3. Different department HOD is blocked
  const crossHodRes = makeRes();
  await ctrl.reviewHodLeave(
    {
      user: { username: 'HOD_CS', role: 'hod' },
      params: { id: String(leaveId) },
      body: { status: 'Approved' },
    },
    crossHodRes,
  );
  assert.equal(crossHodRes.out.statusCode, 403);

  // 4. Own department HOD approves leave
  const approveRes = makeRes();
  await ctrl.reviewHodLeave(
    {
      user: { username: 'HOD_EC', role: 'hod' },
      params: { id: String(leaveId) },
      body: { status: 'Approved' },
    },
    approveRes,
  );
  assert.equal(approveRes.out.statusCode, 200);
  assert.equal(approveRes.out.body.leaveRequest.status, 'Approved');
  assert.equal(approveRes.out.body.leaveRequest.reviewedBy, 'HOD_EC');

  // 5. Re-reviewing an already approved leave is rejected with 409
  const duplicateRes = makeRes();
  await ctrl.reviewHodLeave(
    {
      user: { username: 'HOD_EC', role: 'hod' },
      params: { id: String(leaveId) },
      body: { status: 'Rejected' },
    },
    duplicateRes,
  );
  assert.equal(duplicateRes.out.statusCode, 409);

  // 6. Faculty sees Approved status reflected
  const facListRes = makeRes();
  await ctrl.listFacultyLeaves(
    { user: { username: 'FAC_EC_01', role: 'faculty' } },
    facListRes,
  );
  assert.equal(facListRes.out.statusCode, 200);
  assert.equal(facListRes.out.body.leaveRequests[0].status, 'Approved');
});

test('faculty leave submission validates date order and required reason', async () => {
  const ctrl = loadController();
  const invalidDateRes = makeRes();
  await ctrl.createFacultyLeave(
    {
      user: { username: 'FAC_EC_01', role: 'faculty' },
      body: {
        leaveType: 'Medical Leave',
        fromDate: '2026-12-22',
        toDate: '2026-12-20',
        numberOfDays: 1,
        reason: 'Medical checkup',
      },
    },
    invalidDateRes,
  );
  assert.equal(invalidDateRes.out.statusCode, 400);

  const missingReasonRes = makeRes();
  await ctrl.createFacultyLeave(
    {
      user: { username: 'FAC_EC_01', role: 'faculty' },
      body: {
        leaveType: 'Medical Leave',
        fromDate: '2026-12-20',
        toDate: '2026-12-20',
        numberOfDays: 1,
        reason: '   ',
      },
    },
    missingReasonRes,
  );
  assert.equal(missingReasonRes.out.statusCode, 400);
});

test('listDepartmentColleagues returns deduplicated peers in same department excluding caller', async () => {
  const ctrl = loadController();
  const res = makeRes();
  await ctrl.listDepartmentColleagues(
    { user: { id: 'EC0001', username: 'EC0001', role: 'faculty' } },
    res,
  );
  assert.equal(res.out.statusCode, 200);
  assert.equal(res.out.body.deptCode, 'EC');
  assert.deepEqual(
    res.out.body.colleagues.map((c) => c.facultyId),
    ['EC0002', 'EC001'],
  );
  assert.equal(
    res.out.body.colleagues[0].department,
    'Electronics & Communication Engineering',
  );
});
