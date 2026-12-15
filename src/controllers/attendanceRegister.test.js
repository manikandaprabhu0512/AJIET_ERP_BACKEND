const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createRequire } = require("node:module");
const filename = path.join(__dirname, "academicController.js");
const nativeRequire = createRequire(filename);

function setup({ writeFails = false } = {}) {
  const calls = [], exports = {};
  const query = async (sql, values = []) => {
    calls.push({ sql, values });
    if (sql.trim().startsWith("CREATE") || sql.startsWith("ALTER")) return [{}];
    if (sql.startsWith("SHOW")) return [[{ Field: "exists" }]];
    if (sql.includes("FROM curriculum_subject_allotments csa")) return [[{ id: 1, dept_code: "EC", dept_name: "Electronics & Communication Engineering", subject_name: "Integrated Networks", subject_category: "IPCC" }]];
    if (sql.includes("FROM student_profiles sp")) return [[{ usn: "4JK26EC001", student_name: "One" }, { usn: "4JK26EC002", student_name: "Two" }]];
    if (sql.startsWith("INSERT INTO faculty_attendance_sessions")) return [{ insertId: 91 }];
    if (sql.startsWith("DELETE FROM faculty_attendance_records")) return [{}];
    if (sql.startsWith("INSERT INTO faculty_attendance_records")) {
      if (writeFails) throw Error("Write failed");
      return [{}];
    }
    throw Error("Unexpected query: " + sql);
  };
  const connection = { query, beginTransaction: async () => calls.push("begin"), commit: async () => calls.push("commit"), rollback: async () => calls.push("rollback"), release: () => calls.push("release") };
  const db = { query, getConnection: async () => connection };
  vm.runInNewContext(fs.readFileSync(filename, "utf8"), { exports, console: { error() {} },
    require: (name) => name === "../config/db" ? db : name === "../models/ensureFacultyIaExternalColumn" ? async () => {} : nativeRequire(name) });
  const req = { user: { role: "faculty", username: "EC0001" }, body: { subjectCode: "25EC33", subjectName: "Networks", academicYear: "2026-27", semester: 3, section: "Section A", attendanceDate: "2026-01-01", period: 2, hours: 3, sessionType: "Lab", experimentLabel: "Experiment 1", plannedTopic: "Signals", actualTopic: "Sampling", students: [{ studentId: "4JK26EC001", status: "P" }, { studentId: "4JK26EC002", status: "A" }] } };
  const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, set() {} };
  return { ...exports, req, res, calls };
}

test("lab save atomically writes one session and three hourly records per student", async () => {
  const f = setup();
  await f.submitFacultyAttendance(f.req, f.res);
  assert.equal(f.res.code, 201);
  const session = f.calls.find((c) => c.sql?.startsWith("INSERT INTO faculty_attendance_sessions"));
  assert.equal(session.values[7], 3); assert.equal(session.values[8], "Lab");
  assert.equal(session.values[10], "All students");
  assert.deepEqual(Array.from(session.values.slice(-3)), ["Experiment 1", "Signals", "Sampling"]);
  const records = f.calls.find((c) => c.sql?.startsWith("INSERT INTO faculty_attendance_records"));
  assert.equal(records.values.length, 72);
  for (let offset = 0; offset < records.values.length; offset += 12) assert.equal(records.values[offset + 11], 91);
  assert.equal(f.calls.includes("commit"), true); assert.equal(f.calls.includes("rollback"), false);
  const deletion = f.calls.find((c) => c.sql?.startsWith("DELETE FROM faculty_attendance_records"));
  assert.deepEqual(Array.from(deletion.values), [91, 2, 3, 4]);
});

test("failure rolls session metadata and marks back together", async () => {
  const f = setup({ writeFails: true });
  await f.submitFacultyAttendance(f.req, f.res);
  assert.equal(f.res.code, 500); assert.equal(f.calls.includes("rollback"), true);
  assert.equal(f.calls.includes("commit"), false); assert.equal(f.calls.at(-1), "release");
});

test("invalid and unauthorized attendance never enters the save transaction", async () => {
  for (const changes of [{ sessionType: "", }, { sessionType: "Theory", practicalBatchId: 9 }, { actualTopic: "x".repeat(4001) }]) {
    const f = setup(); Object.assign(f.req.body, changes);
    await f.submitFacultyAttendance(f.req, f.res);
    assert.equal(f.res.code, 400); assert.equal(f.calls.includes("begin"), false);
  }
  const f = setup(); f.req.user.role = "student";
  await f.submitFacultyAttendance(f.req, f.res);
  assert.equal(f.res.code, 403); assert.equal(f.calls.length, 0);
});
