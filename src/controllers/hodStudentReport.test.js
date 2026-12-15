const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require.resolve("./academicController"), "utf8");
const handler = source.slice(source.indexOf("exports.getHodStudentAssessmentReport ="), source.indexOf("// 9. Get Student Academic Grades"));

function setup({ role = "hod", studentExists = true } = {}) {
  const queries = [];
  const context = { exports: {}, console, getStudentBranchValues: () => ["EC"], ensureFacultyAssessmentTables: async () => {},
    getFacultyAssessments: async () => [{ semester: 3, external: 40, credits: 4 }],
    db: { query: async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes("FROM faculty f")) return [[{ dept_code: "EC", dept_name: "Electronics" }]];
      if (sql.includes("FROM student_profiles")) return [studentExists ? [{ usn: "4JK25EC001" }] : []];
      if (sql.includes("FROM student_academic_records")) return [[{ semester: 2, grade_point: 9, credits: 4 }]];
      throw Error("Unexpected query");
    } },
  };
  vm.runInNewContext(handler, context);
  const req = { user: { role, id: "EC001" }, params: { usn: "4jk25ec001" } };
  const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, set(name, value) { this.cache = [name, value]; } };
  return { run: () => context.exports.getHodStudentAssessmentReport(req, res), queries, res };
}

test("HOD report returns historical semesters and faculty results after department verification", async () => {
  const f = setup(); await f.run();
  assert.equal(f.res.code, 200);
  assert.deepEqual(Array.from(f.res.body.availableSemesters), [2, 3]);
  assert.equal(f.res.body.facultyAssessments[0].external, 40);
  assert.equal(f.res.body.records[0].grade_point, 9);
  assert.deepEqual(f.res.cache, ["Cache-Control", "no-store"]);
  assert.equal(f.queries.at(-1).params[0], "4JK25EC001");
});

test("other roles and students outside the HOD department cannot access academic records", async () => {
  const other = setup({ role: "faculty" }); await other.run();
  assert.equal(other.res.code, 403); assert.equal(other.queries.length, 0);
  const outside = setup({ studentExists: false }); await outside.run();
  assert.equal(outside.res.code, 404);
  assert.equal(outside.queries.some(({ sql }) => sql.includes("student_academic_records")), false);
});
