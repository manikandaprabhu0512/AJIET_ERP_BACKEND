const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function setup(overrides = {}) {
  const queries = [];
  const state = {
    batches: overrides.batches || [
      { id: 1, dept_code: "EC", enrolled_year: "2025", semester: "3", section: "Section A", batch_number: 1, batch_name: "Batch 1" },
      { id: 2, dept_code: "EC", enrolled_year: "2025", semester: "3", section: "Section A", batch_number: 2, batch_name: "Batch 2" },
      { id: 3, dept_code: "EC", enrolled_year: "2025", semester: "3", section: "Section A", batch_number: 3, batch_name: "Batch 3" },
    ],
    assigned: overrides.assigned || [
      { batch_id: 1, usn: "4JK25EC001", full_name: "Aarav", branch: "EC", current_semester: "3", section: "Section A" },
    ],
    students: overrides.students || [
      { usn: "4JK25EC001", full_name: "Aarav", branch: "EC", current_semester: "3", section: "Section A" },
      { usn: "4JK25EC002", full_name: "Priya", branch: "EC", current_semester: "3", section: "Section A" },
      { usn: "4JK25EC003", full_name: "Rohan", branch: "EC", current_semester: "3", section: "Section A" },
    ],
  };

  const runSql = async (sql, params = []) => {
    queries.push({ sql, params });
    if (sql.includes("FROM faculty f") && sql.includes("f.is_hod = TRUE")) {
      return [[{ dept_code: "EC", dept_name: "Electronics & Communication Engineering" }]];
    }
    if (sql.includes("INSERT IGNORE INTO practical_batches") && sql.includes("VALUES (?, ?, ?, ?, ?, ?, ?)")) {
      const batchNum = Number(params[4]);
      if (!state.batches.some((b) => b.batch_number === batchNum)) {
        const nextId = state.batches.reduce((m, b) => Math.max(m, b.id), 0) + 1;
        state.batches.push({
          id: nextId,
          dept_code: "EC",
          enrolled_year: params[1],
          semester: params[2],
          section: params[3],
          batch_number: batchNum,
          batch_name: params[5],
        });
      }
      return [{}];
    }
    if (sql.includes("CREATE TABLE IF NOT EXISTS")) {
      return [{}];
    }
    if (sql.includes("FROM practical_batches") && sql.includes("ORDER BY batch_number ASC")) {
      return [state.batches];
    }
    if (sql.includes("FROM practical_batch_students pbs") && sql.includes("JOIN student_profiles sp")) {
      return [state.assigned];
    }
    if (sql.includes("FROM student_profiles sp") && sql.includes("ORDER BY sp.usn ASC")) {
      return [state.students];
    }
    if (sql.includes("SELECT COUNT(*) AS existingCount")) {
      return [[{ existingCount: state.batches.length, maxNumber: state.batches.length }]];
    }
    if (sql.includes("SELECT COUNT(*) AS totalBatches")) {
      return [[{ totalBatches: state.batches.length }]];
    }
    if (sql.includes("SELECT COALESCE(MAX(batch_number), 0) AS maxNumber")) {
      return [[{ maxNumber: state.batches.reduce((m, b) => Math.max(m, b.batch_number), 0) }]];
    }
    if (sql.includes("DELETE FROM practical_batches")) {
      const targetId = Number(params[0]);
      state.batches = state.batches.filter((b) => b.id !== targetId);
      return [{ affectedRows: 1 }];
    }
    if (sql.includes("DELETE FROM practical_batch_students WHERE batch_id = ? AND dept_code = ?")) {
      const targetId = Number(params[0]);
      state.assigned = state.assigned.filter((a) => a.batch_id !== targetId);
      return [{ affectedRows: 1 }];
    }
    if (sql.includes("FROM practical_batches") && sql.includes("batch_number = ?")) {
      const found = state.batches.find((b) => b.batch_number === Number(params[4]));
      return [found ? [found] : []];
    }
    if (sql.includes("INSERT INTO practical_batches")) {
      const nextId = state.batches.reduce((m, b) => Math.max(m, b.id), 0) + 1;
      const newBatch = {
        id: nextId,
        dept_code: "EC",
        enrolled_year: params[1],
        semester: params[2],
        section: params[3],
        batch_number: Number(params[4]),
        batch_name: params[5],
      };
      state.batches.push(newBatch);
      return [{ insertId: nextId }];
    }
    if (sql.includes("FROM practical_batches") && sql.includes("WHERE dept_code = ?") && sql.includes("enrolled_year IN")) {
      return [state.batches];
    }
    if (sql.includes("FROM curriculum_subject_allotments csa")) {
      return [[{ id: 1, dept_code: "EC", dept_name: "Electronics & Communication Engineering", subject_name: "DSP Lab" }]];
    }
    if (sql.includes("TRIM(COALESCE(sp.enrolled_year, ''))") && sql.includes("FROM student_profiles sp")) {
      return [state.students.map((s) => ({ usn: s.usn, enrolled_year: "2025" }))];
    }
    if (sql.includes("SELECT batch_id, UPPER(usn) AS usn")) {
      return [state.assigned.map((a) => ({ batch_id: a.batch_id, usn: a.usn }))];
    }
    if (sql.includes("FROM practical_batches") && sql.includes("WHERE id = ? AND dept_code = ?")) {
      const found = state.batches.find((b) => b.id === Number(params[0]));
      return [found ? [found] : []];
    }
    if (sql.includes("SELECT UPPER(sp.usn) AS usn") && sql.includes("FROM student_profiles sp")) {
      return [state.students.filter((s) => params.includes(s.usn)).map((s) => ({ usn: s.usn }))];
    }
    if (sql.includes("FROM practical_batch_students pbs") && sql.includes("JOIN practical_batches pb")) {
      const requestedUsns = params.slice(4);
      const conflicts = state.assigned
        .filter((a) => requestedUsns.includes(a.usn))
        .map((a) => ({
          usn: a.usn,
          batch_name: state.batches.find((b) => b.id === a.batch_id)?.batch_name || "Batch 1",
        }));
      return [conflicts];
    }
    if (sql.includes("INSERT INTO practical_batch_students")) {
      for (let i = 0; i < params.length; i += 7) {
        const batchId = Number(params[i]);
        const usn = params[i + 5];
        const profile = state.students.find((s) => s.usn === usn) || {};
        state.assigned.push({ batch_id: batchId, usn, ...profile });
      }
      return [{ affectedRows: params.length / 7 }];
    }
    if (sql.includes("DELETE FROM practical_batch_students")) {
      const before = state.assigned.length;
      state.assigned = state.assigned.filter(
        (a) => !(a.batch_id === Number(params[0]) && a.usn === params[1]),
      );
      return [{ affectedRows: before - state.assigned.length }];
    }
    return [[]];
  };

  const connection = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release() {},
    query: runSql,
  };
  const exports = {};
  const departmentScope = require("../services/departmentScope");
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "academicController.js"), "utf8"),
    {
      exports,
      console: { error() {} },
      require: (name) => {
        if (name === "../config/db") return { query: runSql, getConnection: async () => connection };
        if (name === "../services/departmentScope") return departmentScope;
        if (name === "../services/attendanceWindow") return {};
        return {};
      },
    },
  );
  const res = {
    code: 200,
    status(c) {
      this.code = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  };
  return { exports, res, state, hodUser: { role: "hod", id: "HOD_EC" } };
}

test("rejects non-HOD users from practical batch endpoints", async () => {
  const app = setup();
  await app.exports.getHodPracticalBatches(
    { user: { role: "faculty", username: "FAC1" }, query: { enrolledYear: "2025" } },
    app.res,
  );
  assert.equal(app.res.code, 403);
});

test("lists batch counts and excludes assigned students from unassignedStudents", async () => {
  const app = setup();
  await app.exports.getHodPracticalBatches(
    { user: app.hodUser, query: { enrolledYear: "2025", semester: "3", section: "Section A" } },
    app.res,
  );
  assert.equal(app.res.code, 200);
  assert.equal(app.res.body.batches[0].studentCount, 1);
  assert.equal(app.res.body.batches[1].studentCount, 0);
  assert.deepEqual(
    app.res.body.unassignedStudents.map((s) => s.usn),
    ["4JK25EC002", "4JK25EC003"],
  );
});

test("creates Batch 3 after default Batch 1 and Batch 2 slots when empty, and increments afterwards", async () => {
  const app = setup({ batches: [], assigned: [] });
  await app.exports.createHodPracticalBatch(
    { user: app.hodUser, body: { enrolledYear: "2025", semester: "3", section: "Section A" } },
    app.res,
  );
  assert.equal(app.res.code, 201);
  assert.equal(app.res.body.batches.at(-1).batchName, "Batch 3");
});

test("materializes static slot Batch 1 on first student assignment", async () => {
  const app = setup({ batches: [], assigned: [] });
  await app.exports.assignStudentsToPracticalBatch(
    {
      user: app.hodUser,
      params: { batchId: "slot" },
      body: {
        batchNumber: 1,
        enrolledYear: "2025",
        semester: "3",
        section: "Section A",
        usns: ["4JK25EC002"],
      },
    },
    app.res,
  );
  assert.equal(app.res.code, 201);
  assert.equal(app.res.body.batches.length, 1);
  assert.equal(app.res.body.batches[0].batchName, "Batch 1");
  assert.equal(app.res.body.batches[0].studentCount, 1);
});

test("assigns unassigned students to Batch 2 and blocks duplicates", async () => {
  const app = setup();
  await app.exports.assignStudentsToPracticalBatch(
    { user: app.hodUser, params: { batchId: "2" }, body: { usns: ["4JK25EC002"] } },
    app.res,
  );
  assert.equal(app.res.code, 201);
  assert.equal(app.res.body.batches[1].studentCount, 1);
  assert.deepEqual(
    app.res.body.unassignedStudents.map((s) => s.usn),
    ["4JK25EC003"],
  );

  await app.exports.assignStudentsToPracticalBatch(
    { user: app.hodUser, params: { batchId: "3" }, body: { usns: ["4JK25EC002"] } },
    app.res,
  );
  assert.equal(app.res.code, 409);
});

test("removes student from assigned batch and restores to unassigned pool", async () => {
  const app = setup();
  await app.exports.removeStudentFromPracticalBatch(
    { user: app.hodUser, params: { batchId: "1", usn: "4JK25EC001" } },
    app.res,
  );
  assert.equal(app.res.code, 200);
  assert.equal(app.res.body.batches[0].studentCount, 0);
  assert.equal(app.res.body.unassignedStudents.length, 3);
});

test("removes all created practical batches including the last remaining batch", async () => {
  const app = setup();
  await app.exports.deleteHodPracticalBatch(
    { user: app.hodUser, params: { batchId: "3" } },
    app.res,
  );
  assert.equal(app.res.code, 200);
  assert.equal(app.res.body.batches.length, 2);

  await app.exports.deleteHodPracticalBatch(
    { user: app.hodUser, params: { batchId: "2" } },
    app.res,
  );
  assert.equal(app.res.code, 200);
  assert.equal(app.res.body.batches.length, 1);

  await app.exports.deleteHodPracticalBatch(
    { user: app.hodUser, params: { batchId: "1" } },
    app.res,
  );
  assert.equal(app.res.code, 200);
  assert.equal(app.res.body.batches.length, 0);
});

test("returns practical batches and assigned student IDs for faculty lab subject", async () => {
  const app = setup();
  await app.exports.getFacultyPracticalBatches(
    {
      user: { role: "faculty", username: "FAC1" },
      query: {
        subject_code: "25EC31",
        semester: "3",
        section: "Section A",
        academic_year: "2025-26",
      },
    },
    app.res,
  );
  assert.equal(app.res.code, 200);
  assert.equal(app.res.body.batches.length, 3);
  assert.deepEqual([...app.res.body.batches[0].studentIds], ["4JK25EC001"]);
  assert.equal(app.res.body.batches[0].studentCount, 1);
});

test("ignores duplicate empty filter scopes and returns only the active HOD batch set", async () => {
  const app = setup({
    batches: [
      { id: 1, dept_code: "EC", enrolled_year: "2025", semester: "", section: "", batch_number: 1, batch_name: "Batch 1" },
      { id: 2, dept_code: "EC", enrolled_year: "2025", semester: "", section: "", batch_number: 2, batch_name: "Batch 2" },
      { id: 3, dept_code: "EC", enrolled_year: "2025", semester: "", section: "", batch_number: 3, batch_name: "Batch 3" },
      { id: 4, dept_code: "EC", enrolled_year: "2025", semester: "", section: "", batch_number: 4, batch_name: "Batch 4" },
      { id: 11, dept_code: "EC", enrolled_year: "2025", semester: "3", section: "Section A", batch_number: 1, batch_name: "Batch 1" },
      { id: 12, dept_code: "EC", enrolled_year: "2025", semester: "3", section: "Section A", batch_number: 2, batch_name: "Batch 2" },
    ],
    assigned: [
      { batch_id: 11, usn: "4JK25EC001", full_name: "Aarav", branch: "EC", current_semester: "3", section: "Section A" },
      { batch_id: 12, usn: "4JK25EC002", full_name: "Priya", branch: "EC", current_semester: "3", section: "Section A" },
    ],
  });
  await app.exports.getFacultyPracticalBatches(
    {
      user: { role: "faculty", username: "FAC1" },
      query: {
        subject_code: "25EC31",
        semester: "3",
        section: "Section A",
        academic_year: "2025-26",
      },
    },
    app.res,
  );
  assert.equal(app.res.code, 200);
  assert.deepEqual(
    [...app.res.body.batches].map((b) => `${b.batchName}:${b.studentCount}`),
    ["Batch 1:1", "Batch 2:1"],
  );
});
