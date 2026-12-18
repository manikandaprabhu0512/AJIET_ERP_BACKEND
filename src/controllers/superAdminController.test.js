const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const departmentScope = require("../services/departmentScope");

function loadController() {
  const state = {
    passwords: {
      student: "StudentPass123",
      faculty: "FacultyPass123",
      hod: "HodPass123",
    },
    students: [
      {
        id: 1,
        user_id: 101,
        usn: "4JK25EC019",
        full_name: "HARSHA",
        email: "harsha@ajiet.edu.in",
        mobile_country_code: "+91",
        mobile: "9876543210",
        branch: "B.E. in Electronics & Communication Engineering",
        enrolled_year: "2026",
        academic_year: "2026-27",
        current_semester: "Semester 3",
        section: "Section A",
        program_type: "UG",
        is_blocked: 0,
      },
    ],
    faculties: [
      {
        faculty_id: "EC0001",
        user_id: 20,
        title: "Mr.",
        full_name: "nikhil",
        department: "Electronics & Communication Engineering",
        designation: "Adjunct Professor",
        registration_data: JSON.stringify({ mobile: "9123456789" }),
        email: "nikil@gamil.com",
        is_blocked: 0,
      },
    ],
    hods: [
      {
        faculty_id: "HOD_EC",
        name: "Dr. Ravindra K",
        dept_code: "EC",
        designation: "Professor & Head of Department",
        email: "hodec@ajiet.edu.in",
        mobile: "9988776655",
        is_hod: 1,
        is_blocked: 0,
        dept_name: "Electronics & Communication Engineering",
        hod_title: "Dr.",
        hod_full_name: "Ravindra K",
        hod_dial_code: "+91",
        hod_mobile: "9988776655",
        hod_is_active: 1,
        hod_completed_at: "2026-12-08",
      },
    ],
    settings: [],
  };

  const query = async (sql, params = []) => {
    if (sql.startsWith("SELECT password_hash FROM users")) {
      const role = params[1];
      if (params[0] === "MISSING") return [[]];
      return [role === "hod" ? [] : [{ password_hash: state.passwords[role] }]];
    }
    if (sql.startsWith("SELECT password_hash FROM faculty")) {
      return [
        [{ password_hash: state.passwords[params[1] ? "hod" : "faculty"] }],
      ];
    }
    if (sql.includes("SHOW COLUMNS FROM")) return [[{ Field: "is_blocked" }]];
    if (sql.includes("CREATE TABLE IF NOT EXISTS erp_system_settings"))
      return [[]];
    if (sql.includes("CREATE TABLE IF NOT EXISTS student_edit_notice_reads"))
      return [[]];
    if (sql.includes("FROM erp_system_settings")) {
      const row = state.settings.find((s) => s.setting_key === params[0]);
      return [row ? [row] : []];
    }
    if (sql.includes("INSERT INTO erp_system_settings")) {
      const [setting_key, setting_value, version, updated_by] = params;
      const existing = state.settings.find(
        (s) => s.setting_key === setting_key,
      );
      const updated_at = new Date();
      if (existing) {
        existing.setting_value = setting_value;
        existing.version = version;
        existing.updated_by = updated_by;
        existing.updated_at = updated_at;
      } else {
        state.settings.push({
          setting_key,
          setting_value,
          version,
          updated_by,
          updated_at,
        });
      }
      return [{ affectedRows: 1 }];
    }
    if (sql.includes("SELECT dept_code, dept_name FROM departments")) {
      return [
        [
          {
            dept_code: "EC",
            dept_name: "Electronics & Communication Engineering",
          },
          { dept_code: "CSE", dept_name: "Computer Science & Engineering" },
        ],
      ];
    }
    if (sql.includes("FROM student_profiles sp")) return [state.students];
    if (sql.includes("FROM faculty_profiles fp")) return [state.faculties];
    if (sql.includes("FROM faculty f")) return [state.hods];
    if (sql.includes("SELECT user_id, usn FROM student_profiles")) {
      const found = state.students.find((s) => s.usn === params[0]);
      return [found ? [found] : []];
    }
    if (sql.includes("UPDATE users SET email = ?"))
      return [{ affectedRows: 1 }];
    if (sql.includes("UPDATE student_profiles")) {
      state.students[0].full_name = params[0];
      state.students[0].email = params[1];
      return [{ affectedRows: 1 }];
    }
    if (
      sql.includes("UPDATE users u") &&
      sql.includes("SET u.is_blocked = ?")
    ) {
      state.students[0].is_blocked = params[0];
      return [{ affectedRows: 1 }];
    }
    if (sql.includes("UPDATE faculty SET is_blocked = ?")) {
      state.hods[0].is_blocked = params[0];
      return [{ affectedRows: 1 }];
    }
    if (sql.includes("UPDATE hod_profiles SET is_active = ?")) {
      state.hods[0].hod_is_active = params[0];
      return [{ affectedRows: 1 }];
    }
    if (sql.includes("DELETE FROM hod_profiles")) return [{ affectedRows: 1 }];
    if (sql.includes("DELETE FROM faculty WHERE UPPER(faculty_id) = ?")) {
      const before = state.hods.length;
      state.hods = state.hods.filter((h) => h.faculty_id !== params[0]);
      return [{ affectedRows: before - state.hods.length }];
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  };

  const connection = {
    query,
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
  };

  const db = { query, getConnection: async () => connection };
  const filePath = path.join(__dirname, "superAdminController.js");
  const code = fs.readFileSync(filePath, "utf8");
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
      if (id === "../config/db") return db;
      if (id === "../services/departmentScope") return departmentScope;
      if (id === "../services/accountBlockSchema") {
        return require("../services/accountBlockSchema");
      }
      if (id === "../services/studentEditPermission") {
        return require("../services/studentEditPermission");
      }
      return require(id);
    },
    mod,
    filePath,
    __dirname,
  );
  return { ctrl: mod.exports, state };
}

function makeRes() {
  const out = { statusCode: 200, headers: {}, body: null };
  return {
    out,
    set: (k, v) => {
      out.headers[k] = v;
    },
    status: (code) => {
      out.statusCode = code;
      return {
        json: (data) => {
          out.body = data;
          return out;
        },
      };
    },
    json: (data) => {
      out.body = data;
      return out;
    },
  };
}

test("getDirectory returns students, faculties, and hods with formatted fields", async () => {
  const { ctrl } = loadController();
  const res = makeRes();
  await ctrl.getDirectory({}, res);

  assert.equal(res.out.statusCode, 200);
  assert.equal(res.out.body.students[0].usn, "4JK25EC019");
  assert.equal(res.out.body.students[0].deptCode, "EC");
  assert.equal(res.out.body.faculties[0].facultyId, "EC0001");
  assert.equal(res.out.body.faculties[0].mobile, "9123456789");
  assert.equal(res.out.body.hods[0].facultyId, "HOD_EC");
});

test("updateStudent, toggleRestrict, and deleteAccount modify records cleanly", async () => {
  const { ctrl, state } = loadController();

  const editRes = makeRes();
  await ctrl.updateStudent(
    {
      params: { id: "4JK25EC019" },
      body: {
        name: "HARSHA K",
        email: "harsha.k@ajiet.edu.in",
        mobile: "9876543210",
        branch: "B.E. in Electronics & Communication Engineering",
      },
    },
    editRes,
  );
  assert.equal(editRes.out.statusCode, 200);
  assert.equal(state.students[0].full_name, "HARSHA K");

  const blockRes = makeRes();
  await ctrl.toggleRestrict(
    { params: { role: "hod", id: "HOD_EC" }, body: { blocked: true } },
    blockRes,
  );
  assert.equal(blockRes.out.statusCode, 200);
  assert.equal(state.hods[0].is_blocked, 1);
  assert.equal(state.hods[0].hod_is_active, 0);

  const delRes = makeRes();
  await ctrl.deleteAccount({ params: { role: "hod", id: "HOD_EC" } }, delRes);
  assert.equal(delRes.out.statusCode, 200);
  assert.equal(state.hods.length, 0);
});

test("only superadmin can reveal one password for each supported role", async () => {
  const { ctrl } = loadController();
  for (const role of ["student", "faculty", "hod", "admin", undefined]) {
    const res = makeRes();
    await ctrl.getPassword(
      { user: { role }, params: { role: "student", id: "4JK25EC019" } },
      res,
    );
    assert.equal(res.out.statusCode, 403);
    assert.equal(res.out.body.password, undefined);
  }
  for (const [role, id, password] of [
    ["student", "4JK25EC019", "StudentPass123"],
    ["faculty", "EC0001", "FacultyPass123"],
    ["hod", "HODEC", "HodPass123"],
  ]) {
    const res = makeRes();
    await ctrl.getPassword(
      { user: { role: "superadmin" }, params: { role, id } },
      res,
    );
    assert.equal(res.out.statusCode, 200);
    assert.equal(res.out.body.password, password);
    assert.equal(res.out.headers["Cache-Control"], "no-store");
  }
});

test("password reveal does not return legacy hashes or other account roles", async () => {
  const { ctrl, state } = loadController();
  state.passwords.student = await require("bcryptjs").hash("old", 4);
  let res = makeRes();
  await ctrl.getPassword(
    {
      user: { role: "superadmin" },
      params: { role: "student", id: "4JK25EC019" },
    },
    res,
  );
  assert.equal(res.out.statusCode, 409);
  assert.equal(res.out.body.password, undefined);
  res = makeRes();
  await ctrl.getPassword(
    {
      user: { role: "superadmin" },
      params: { role: "superadmin", id: "ADMIN" },
    },
    res,
  );
  assert.equal(res.out.statusCode, 400);
  res = makeRes();
  await ctrl.getPassword(
    {
      user: { role: "superadmin" },
      params: { role: "student", id: "MISSING" },
    },
    res,
  );
  assert.equal(res.out.statusCode, 404);
});
