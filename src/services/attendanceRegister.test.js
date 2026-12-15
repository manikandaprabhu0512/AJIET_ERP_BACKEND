const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildAttendanceRegister, createAttendanceRegisterService, saveAttendanceSession } = require("./attendanceRegister");
const students = [{ usn: "U1", student_name: "One" }, { usn: "U2", student_name: "Two" }, { usn: "U3", student_name: "Three" }];
const base = { attendance_date: "2026-12-01", period: 1, usn: "U1", status: "P", session_type: "Theory" };
const theory = (records) => buildAttendanceRegister({ students, records, sessionType: "Theory", allowedTypes: ["Theory", "Lab"] });

test("theory separates periods on the same day and missing marks never become absences", () => {
  const data = theory([base, { ...base, usn: "U2", status: "A" }, { ...base, period: 2, status: "A" }, { ...base, attendance_date: "2026-12-02", session_type: "Lab" }]);
  assert.equal(data.sessions.length, 2);
  assert.deepEqual(data.students.map((s) => [s.usn, s.attendedHours, s.recordedHours, s.attendancePercent]),
    [["U1", 1, 2, 50], ["U2", 0, 1, 0], ["U3", 0, 0, null]]);
  assert.equal(data.students[1].cells[1], null);
  assert.equal(data.students[2].cells[0], null);
});

test("a three-hour lab is one column, counts actual P/A hours, and retains partial records", () => {
  const records = [1, 2, 3].flatMap((period) => [
    { ...base, period, session_type: "Lab", attendance_session_id: 5, start_period: 1, hours: 3, batch_id: 9, batch_name: "Batch 1", experiment_label: "Experiment 2", status: period === 3 ? "A" : "P" },
    ...(period === 1 ? [{ ...base, usn: "U2", period, session_type: "Lab", attendance_session_id: 5, start_period: 1, hours: 3, batch_id: 9, batch_name: "Batch 1" }] : []),
  ]);
  const data = buildAttendanceRegister({ students, records, sessionType: "Lab", allowedTypes: ["Theory", "Lab"] });
  assert.equal(data.sessions.length, 1);
  assert.equal(data.sessions[0].experimentLabel, "Experiment 2");
  assert.deepEqual([data.students[0].attendedHours, data.students[0].recordedHours, data.students[0].attendancePercent], [2, 3, 66.67]);
  assert.equal(data.students[0].cells[0].status, "Mixed");
  assert.equal(data.students[1].cells[0].incomplete, true);
  assert.equal(data.students[1].recordedHours, 1);
});

test("batch snapshots preserve historical students and keep other batches out", () => {
  const records = [{ ...base, usn: "OLD", student_name: "Past member", session_type: "Lab", attendance_session_id: 1, batch_id: 9, batch_name: "Batch 1" },
    { ...base, usn: "U2", session_type: "Lab", attendance_session_id: 2, batch_id: 10, batch_name: "Batch 2" }];
  const data = buildAttendanceRegister({ students, records, sessionType: "Lab", allowedTypes: ["Lab"], batchId: 9, batchMembers: ["U1"] });
  assert.deepEqual(data.students.map((s) => s.usn), ["OLD", "U1"]);
  assert.equal(data.sessions.length, 1);
  assert.equal(data.students[1].cells[0], null);
});

test("legacy mixed-subject attendance is not guessed; old lab periods remain distinct", () => {
  const ambiguous = theory([{ ...base, session_type: "" }]);
  assert.equal(ambiguous.sessions.length, 0); assert.equal(ambiguous.warnings.length, 1);
  const old = buildAttendanceRegister({ students, records: [base, { ...base, period: 2 }].map((r) => ({ ...r, session_type: "" })), sessionType: "Lab", allowedTypes: ["Lab"] });
  assert.equal(old.sessions.length, 2);
  assert.equal(old.sessions[0].hours, 1); assert.equal(old.sessions[0].experimentLabel, "");
  assert.ok(old.warnings.length);
  const filtered = buildAttendanceRegister({ students, records: [{ ...base, session_type: "Lab" }], sessionType: "Lab", allowedTypes: ["Lab"], batchId: 9 });
  assert.equal(filtered.sessions.length, 0); assert.ok(filtered.warnings.length);
});

function serviceFixture({ assigned = true } = {}) {
  const calls = [];
  const db = { async query(sql, values) {
    calls.push({ sql, values });
    if (sql.startsWith("CREATE")) return [{}];
    if (sql.startsWith("SHOW")) return [[{ Field: "attendance_session_id" }]];
    if (sql.includes("FROM faculty_attendance_records a")) return [[base]];
    throw Error("Unexpected query: " + sql);
  } };
  const service = createAttendanceRegisterService({ db, ensureTables: async () => {}, ensureBatchTables: async () => {},
    getAllocation: async (...args) => { calls.push({ allocationArgs: args.slice(1) }); return assigned ? { subject_name: "Networks", subject_category: "IPCC", dept_code: "EC" } : null; },
    getStudents: async () => students });
  return { service, calls };
}
const user = { username: "EC0001", role: "faculty" };
const query = { subject_code: "25EC33", semester: "3", section: "Section A", academic_year: "2026-27", session_type: "Theory", from_date: "2026-12-01", to_date: "2026-12-10" };

test("register validates roles, dates and ownership before exposing attendance", async () => {
  const f = serviceFixture();
  for (const role of ["student", "hod", undefined]) await assert.rejects(f.service.load({ ...user, role }, query), { status: 403 });
  for (const input of [{ ...query, from_date: "2026-12-31" }, { ...query, to_date: "2026-02-30" }, { ...query, semester: "3x" }, { ...query, batch_id: "1" }, { ...query, academic_year: "2026-99" }]) await assert.rejects(f.service.load(user, input), { status: 400 });
  assert.equal(f.calls.length, 0);
  const denied = serviceFixture({ assigned: false });
  await assert.rejects(denied.service.load(user, query), { status: 404 });
  assert.equal(denied.calls.filter((c) => c.sql?.includes("faculty_attendance_records")).length, 0);
});

test("date filters and authenticated subject context are parameterized on the server", async () => {
  const f = serviceFixture();
  const result = await f.service.load(user, query);
  assert.equal(result.fromDate, query.from_date); assert.equal(result.toDate, query.to_date);
  const select = f.calls.find((c) => c.sql?.includes("FROM faculty_attendance_records a"));
  assert.match(select.sql, /a\.attendance_date >= \?/); assert.match(select.sql, /a\.attendance_date <= \?/);
  assert.deepEqual(select.values, ["2026-27", 3, "Section A", "25EC33", "2026-12-01", "2026-12-10"]);
  assert.deepEqual(f.calls.find((c) => c.allocationArgs).allocationArgs, ["EC0001", "25EC33", 3, "Section A", "2026-27"]);
});

test("session metadata is upserted by its stable context and returns the existing session id", async () => {
  const calls = [];
  const id = await saveAttendanceSession({ query: async (sql, values) => { calls.push({ sql, values }); return [{ insertId: 42 }]; } },
    { facultyId: "EC0001", academicYear: "2026-27", semester: 3, section: "A", subjectCode: "25EC33", attendanceDate: "2026-12-01", period: 2, hours: 3, sessionType: "Lab", batch: { id: 9, name: "Batch 1" }, experimentLabel: "Exp 1", plannedTopic: "Circuit", actualTopic: "Diode" });
  assert.equal(id, 42); assert.match(calls[0].sql, /id = LAST_INSERT_ID\(id\)/);
  assert.deepEqual(calls[0].values.slice(-5), [9, "Batch 1", "Exp 1", "Circuit", "Diode"]);
});
