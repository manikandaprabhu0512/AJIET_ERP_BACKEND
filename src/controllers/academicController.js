const db = require("../config/db");
const { curriculumFacultyCountSql, legacyFacultyCountSql, withFacultyWorkload } = require("../services/facultyWorkload");
const {
  attendanceClock,
  attendanceWindowError,
} = require("../services/attendanceWindow");
const ensureFacultyIaExternalColumn = require("../models/ensureFacultyIaExternalColumn");
const { ensureAttendanceRegisterSchema, resolveAttendanceBatch, saveAttendanceSession,
  createAttendanceRegisterService, subjectSessionTypes } = require("../services/attendanceRegister");
const subjectCategories = [
  "PCC",
  "IPCC",
  "LAB",
  "Ability Enhancement",
  "Non-Credit",
];
const studentPageSizes = [10, 25, 50, 100];
const {
  getStudentBranchValues,
  getFacultyDepartmentFilter,
} = require("../services/departmentScope");

let facultyAssessmentTablesPromise;
const ensureFacultyAssessmentTables = async () => {
  if (!facultyAssessmentTablesPromise) {
    facultyAssessmentTablesPromise = (async () => {
      await db.query(`
        CREATE TABLE IF NOT EXISTS faculty_attendance_records (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          faculty_id VARCHAR(50) NOT NULL,
          usn VARCHAR(20) NOT NULL,
          academic_year VARCHAR(20) NOT NULL,
          semester TINYINT UNSIGNED NOT NULL,
          section VARCHAR(30) NOT NULL,
          subject_code VARCHAR(30) NOT NULL,
          subject_name VARCHAR(200) NOT NULL DEFAULT '',
          attendance_date DATE NOT NULL,
          period TINYINT UNSIGNED NOT NULL,
          status CHAR(1) NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uq_faculty_attendance_session
            (usn, academic_year, semester, section, subject_code, attendance_date, period),
          INDEX idx_faculty_attendance_student (usn, semester, academic_year),
          INDEX idx_faculty_attendance_subject
            (academic_year, semester, section, subject_code, attendance_date)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await db.query(`
        CREATE TABLE IF NOT EXISTS faculty_ia_marks (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          faculty_id VARCHAR(50) NOT NULL,
          usn VARCHAR(20) NOT NULL,
          academic_year VARCHAR(20) NOT NULL,
          semester TINYINT UNSIGNED NOT NULL,
          section VARCHAR(30) NOT NULL,
          subject_code VARCHAR(30) NOT NULL,
          subject_name VARCHAR(200) NOT NULL DEFAULT '',
          ia1 DECIMAL(5,2) DEFAULT NULL,
          ia2 DECIMAL(5,2) DEFAULT NULL,
          task1 DECIMAL(5,2) DEFAULT NULL,
          task2 DECIMAL(5,2) DEFAULT NULL,
          final_ia DECIMAL(5,2) DEFAULT NULL,
          external DECIMAL(5,2) DEFAULT NULL,
          attendance_i DECIMAL(5,2) DEFAULT NULL,
          attendance_i_captured_at DATETIME DEFAULT NULL,
          attendance_ii DECIMAL(5,2) DEFAULT NULL,
          attendance_ii_captured_at DATETIME DEFAULT NULL,
          source VARCHAR(30) NOT NULL DEFAULT 'Manual Entry',
          submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uq_faculty_ia_student_subject
            (usn, academic_year, semester, section, subject_code),
          INDEX idx_faculty_ia_student (usn, semester, academic_year)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await db.query(`
        CREATE TABLE IF NOT EXISTS faculty_lesson_plans (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          faculty_id VARCHAR(50) NOT NULL,
          dept_code VARCHAR(30) NOT NULL DEFAULT '',
          academic_year VARCHAR(20) NOT NULL,
          semester TINYINT UNSIGNED NOT NULL,
          section VARCHAR(30) NOT NULL,
          subject_code VARCHAR(30) NOT NULL,
          subject_name VARCHAR(200) NOT NULL DEFAULT '',
          session_type VARCHAR(20) NOT NULL DEFAULT 'Theory',
          total_hours SMALLINT UNSIGNED NOT NULL,
          syllabus_file_name VARCHAR(255) NOT NULL DEFAULT '',
          entries_json LONGTEXT NOT NULL,
          hod_status VARCHAR(30) NOT NULL DEFAULT 'Submitted',
          submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uq_faculty_lesson_plan
            (faculty_id, academic_year, semester, section, subject_code, session_type),
          INDEX idx_faculty_lesson_plan_dept (dept_code, academic_year, semester)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      const [sessionTypeCols] = await db.query(
        "SHOW COLUMNS FROM faculty_attendance_records LIKE 'session_type'",
      );
      if (sessionTypeCols.length === 0) {
        await db.query(
          "ALTER TABLE faculty_attendance_records ADD COLUMN session_type VARCHAR(20) NOT NULL DEFAULT '' AFTER period",
        );
      }
      await ensureFacultyIaExternalColumn(db);
      for (const [column, definition] of [
        ["attendance_i", "DECIMAL(5,2) DEFAULT NULL"],
        ["attendance_i_captured_at", "DATETIME DEFAULT NULL"],
        ["attendance_ii", "DECIMAL(5,2) DEFAULT NULL"],
        ["attendance_ii_captured_at", "DATETIME DEFAULT NULL"],
      ]) {
        const [existing] = await db.query(
          "SHOW COLUMNS FROM faculty_ia_marks LIKE ?",
          [column],
        );
        if (existing.length === 0) {
          await db.query(
            `ALTER TABLE faculty_ia_marks ADD COLUMN ${column} ${definition}`,
          );
        }
      }
    })().catch((error) => {
      facultyAssessmentTablesPromise = null;
      throw error;
    });
  }
  await facultyAssessmentTablesPromise;
};

const getFacultyAssessments = async (
  usn,
  semester = null,
  { allowMissingTables = false } = {},
) => {
  const semesterFilter = semester ? " AND semester = ?" : "";
  const assessmentParams = semester ? [usn, semester] : [usn];
  const queryAssessmentRows = async (sql, params) => {
    try {
      const [rows] = await db.query(sql, params);
      return rows;
    } catch (error) {
      if (allowMissingTables && error.code === "ER_NO_SUCH_TABLE") return [];
      throw error;
    }
  };
  const attendanceRows = await queryAssessmentRows(
    `SELECT academic_year, semester, section, subject_code, subject_name,
            COUNT(*) AS period_count,
            SUM(CASE WHEN status = 'P' THEN 1 ELSE 0 END) AS attended_period_count,
            ROUND(
              100 * SUM(CASE WHEN status = 'P' THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0),
              1
            ) AS attendance_percentage
     FROM faculty_attendance_records
     WHERE UPPER(usn) = ?${semesterFilter}
     GROUP BY academic_year, semester, section, subject_code, subject_name
     ORDER BY semester ASC, subject_code ASC`,
    assessmentParams,
  );
  let iaRows;
  try {
    iaRows = await queryAssessmentRows(
      `SELECT academic_year, semester, section, subject_code, subject_name,
              ia1, ia2, task1, task2, final_ia, external,
              attendance_i, attendance_i_captured_at, attendance_ii,
              attendance_ii_captured_at, source, submitted_at
       FROM faculty_ia_marks
       WHERE UPPER(usn) = ?${semesterFilter}
       ORDER BY semester ASC, subject_code ASC`,
      assessmentParams,
    );
  } catch (error) {
    if (!allowMissingTables || error.code !== "ER_BAD_FIELD_ERROR") throw error;
    // Older installations may not have the optional IA and attendance columns.
    iaRows = await queryAssessmentRows(
      `SELECT academic_year, semester, section, subject_code, subject_name,
              ia1, ia2, task1, task2, final_ia, NULL AS external,
              NULL AS attendance_i, NULL AS attendance_i_captured_at,
              NULL AS attendance_ii, NULL AS attendance_ii_captured_at,
              source, submitted_at
       FROM faculty_ia_marks
       WHERE UPPER(usn) = ?${semesterFilter}
       ORDER BY semester ASC, subject_code ASC`,
      assessmentParams,
    );
  }

  const assessmentMap = new Map();
  const getAssessmentKey = (record) =>
    `${record.academic_year}|${record.semester}|${record.section}|${record.subject_code}`;
  attendanceRows.forEach((record) => {
    assessmentMap.set(getAssessmentKey(record), {
      academicYear: record.academic_year,
      semester: Number(record.semester),
      section: record.section,
      subjectCode: record.subject_code,
      subjectName: record.subject_name,
      periodCount: Number(record.period_count),
      attendedPeriodCount: Number(record.attended_period_count),
      attendancePercentage: Number(record.attendance_percentage),
      ia1: null,
      ia2: null,
      task1: null,
      task2: null,
      finalIa: null,
      source: null,
      submittedAt: null,
    });
  });
  iaRows.forEach((record) => {
    const key = getAssessmentKey(record);
    const assessment = assessmentMap.get(key) || {
      academicYear: record.academic_year,
      semester: Number(record.semester),
      section: record.section,
      subjectCode: record.subject_code,
      subjectName: record.subject_name,
      periodCount: 0,
      attendedPeriodCount: 0,
      attendancePercentage: null,
    };
    assessment.ia1 = record.ia1;
    assessment.ia2 = record.ia2;
    assessment.task1 = record.task1;
    assessment.task2 = record.task2;
    assessment.finalIa = record.final_ia;
    assessment.external = record.external;
    assessment.attendanceI = record.attendance_i;
    assessment.attendanceII = record.attendance_ii;
    assessment.source = record.source;
    assessment.submittedAt = record.submitted_at;
    assessmentMap.set(key, assessment);
  });

  const assessments = [...assessmentMap.values()];
  if (assessments.length === 0) return assessments;

  const normalizeSubjectCode = (code) => code.trim().toUpperCase();
  const subjectCodes = [
    ...new Set(
      assessments.map(({ subjectCode }) => normalizeSubjectCode(subjectCode)),
    ),
  ];
  const subjectCredits = await queryAssessmentRows(
    `SELECT subject_code, semester, credits, 0 AS catalog_priority
     FROM subjects WHERE subject_code IN (?)
     UNION ALL
     SELECT subject_code, semester, credits, 1 AS catalog_priority
     FROM curriculum_subjects WHERE subject_code IN (?)
     ORDER BY catalog_priority`,
    [subjectCodes, subjectCodes],
  );
  const creditKey = (subjectCode, semester) =>
    `${semester}|${normalizeSubjectCode(subjectCode)}`;
  // Curriculum credits take precedence when the subject exists in both catalogs.
  const creditsBySubject = new Map(
    subjectCredits.map(({ subject_code, semester, credits }) => [
      creditKey(subject_code, semester),
      credits,
    ]),
  );
  for (const assessment of assessments) {
    assessment.credits =
      creditsBySubject.get(
        creditKey(assessment.subjectCode, assessment.semester),
      ) ?? null;
  }

  return assessments.sort(
    (a, b) =>
      a.subjectCode.localeCompare(b.subjectCode) ||
      a.academicYear.localeCompare(b.academicYear),
  );
};

const getFacultySubjectAllocation = async (
  queryable,
  facultyId,
  subjectCode,
  semester,
  section,
  academicYear,
) => {
  const [rows] = await queryable.query(
    `SELECT csa.id, csa.dept_code, d.dept_name, cs.subject_name, cs.subject_category
     FROM curriculum_subject_allotments csa
     JOIN curriculum_subjects cs
       ON cs.id = csa.curriculum_subject_id
      AND cs.dept_code = csa.dept_code
     JOIN departments d ON d.dept_code = csa.dept_code
     WHERE UPPER(csa.faculty_id) = ? AND UPPER(cs.subject_code) = ?
       AND cs.semester = ? AND csa.section = ? AND csa.academic_year = ?
     LIMIT 1`,
    [facultyId, subjectCode, semester, section, academicYear],
  );
  return rows[0] || null;
};

const getRegisteredStudentsForSubject = async (
  queryable,
  allocation,
  semester,
  section,
  academicYear,
) => {
  const branchValues = getStudentBranchValues(
    allocation.dept_code,
    allocation.dept_name,
  );
  const branchPlaceholders = branchValues
    .map(() => "CONVERT(? USING utf8mb4) COLLATE utf8mb4_unicode_ci")
    .join(", ");
  const [students] = await queryable.query(
    `SELECT UPPER(sp.usn) AS usn, sp.full_name AS student_name
     FROM student_profiles sp
     WHERE CAST(
             REPLACE(LOWER(TRIM(sp.current_semester)), 'semester', '')
             AS UNSIGNED
           ) = ?
       AND sp.academic_year = ?
       AND UPPER(TRIM(sp.section)) = UPPER(TRIM(?))
       AND CONVERT(UPPER(TRIM(sp.branch)) USING utf8mb4) COLLATE utf8mb4_unicode_ci
         IN (${branchPlaceholders})
     ORDER BY usn ASC`,
    [semester, academicYear, section, ...branchValues],
  );
  return students;
};

const findFacultyProfile = async (deptCode, facultyId, queryable = db) => {
  const departmentFilter = getFacultyDepartmentFilter(deptCode);
  const [rows] = await queryable.query(
    `SELECT fp.faculty_id,
            CONCAT_WS(' ', NULLIF(fp.title, ''), fp.full_name) AS name,
            d.dept_code, fp.designation, u.email,
            CASE WHEN UPPER(fp.designation) LIKE '%HOD%' THEN TRUE ELSE FALSE END AS is_hod
     FROM faculty_profiles fp
     JOIN users u ON u.id = fp.user_id AND u.role = 'faculty'
     JOIN departments d ON d.dept_code = ?
     WHERE fp.faculty_id = ? AND ${departmentFilter.sql}
     LIMIT 1`,
    [deptCode, facultyId, ...departmentFilter.values],
  );
  return rows[0] || null;
};

const isValidAcademicYear = (value) => {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  return Boolean(match && Number(match[2]) === (Number(match[1]) + 1) % 100);
};

const isValidDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
};

// 1. Get Department Overview (Counts & Stats)
exports.getDepartmentOverview = async (req, res) => {
  try {
    const deptCode = (req.query.dept || "EC").toUpperCase();

    // Faculty count
    const departmentFilter = getFacultyDepartmentFilter(deptCode);
    const [facultyRows] = await db.query(
      `SELECT COUNT(*) AS total_faculty
       FROM faculty_profiles fp
       JOIN users u ON u.id = fp.user_id AND u.role = 'faculty'
       JOIN departments d ON d.dept_code = ?
       WHERE ${departmentFilter.sql}`,
      [deptCode, ...departmentFilter.values],
    );

    // Subject count
    const [subjectRows] = await db.query(
      "SELECT COUNT(*) as total_subjects FROM subjects WHERE dept_code = ?",
      [deptCode],
    );

    // Allocated count for current academic year
    const [allocRows] = await db.query(
      `SELECT COUNT(DISTINCT subject_code) AS allocated_subjects
       FROM (
         SELECT subject_code
         FROM subject_allocations
         WHERE dept_code = ?
         UNION ALL
         SELECT cs.subject_code
         FROM curriculum_subject_allotments csa
         JOIN curriculum_subjects cs ON csa.curriculum_subject_id = cs.id
         WHERE csa.dept_code = ?
       ) AS allocated_subjects`,
      [deptCode, deptCode],
    );

    res.json({
      deptCode,
      totalFaculty: facultyRows[0].total_faculty,
      totalSubjects: subjectRows[0].total_subjects,
      allocatedSubjects: allocRows[0].allocated_subjects,
    });
  } catch (err) {
    console.error("Error fetching department overview:", err);
    res.status(500).json({
      message: "Failed to fetch department stats",
      error: err.message,
    });
  }
};

// 2. Get Faculties for a Department
exports.getFaculties = async (req, res) => {
  try {
    const deptCode = (req.query.dept || "EC").toUpperCase();
    const departmentFilter = getFacultyDepartmentFilter(deptCode);
    const [rows] = await db.query(
      `SELECT fp.faculty_id,
              CONCAT_WS(' ', NULLIF(fp.title, ''), fp.full_name) AS name,
              d.dept_code, fp.designation, u.email,
              CASE WHEN UPPER(fp.designation) LIKE '%HOD%' THEN TRUE ELSE FALSE END AS is_hod
       FROM faculty_profiles fp
       JOIN users u ON u.id = fp.user_id AND u.role = 'faculty'
       JOIN departments d ON d.dept_code = ?
       WHERE ${departmentFilter.sql}
       ORDER BY is_hod DESC, fp.faculty_id ASC`,
      [deptCode, ...departmentFilter.values],
    );
    res.json({ faculties: rows });
  } catch (err) {
    console.error("Error fetching faculties:", err);
    res
      .status(500)
      .json({ message: "Failed to fetch faculties", error: err.message });
  }
};

exports.getHodStudents = async (req, res) => {
  try {
    if (req.user?.role !== "hod") {
      return res.status(403).json({ message: "HOD access is required." });
    }

    const hodId = String(req.user.id || "")
      .trim()
      .toUpperCase();
    const [[hod]] = await db.query(
      `SELECT f.dept_code, d.dept_name
       FROM faculty f
       JOIN departments d ON d.dept_code = f.dept_code
       WHERE UPPER(f.faculty_id) = ? AND f.is_hod = TRUE
       LIMIT 1`,
      [hodId],
    );
    if (!hod) {
      return res
        .status(403)
        .json({
          message: "The signed-in HOD department could not be verified.",
        });
    }

    const enrolledYear = String(req.query.enrolledYear || "").trim();
    if (enrolledYear && !/^\d{4}$/.test(enrolledYear)) {
      return res
        .status(400)
        .json({ message: "Enrolled year must be a four-digit year." });
    }

    const requestedPage = Number(req.query.page || 1);
    const pageSize = Number(req.query.perPage || 10);
    if (!Number.isInteger(requestedPage) || requestedPage < 1) {
      return res
        .status(400)
        .json({ message: "Page must be a positive integer." });
    }
    if (!studentPageSizes.includes(pageSize)) {
      return res
        .status(400)
        .json({ message: "Page size must be 10, 25, 50, or 100." });
    }

    const semester = String(req.query.semester || "").trim();
    const section = String(req.query.section || "").trim();
    const usnSearch = String(req.query.usn || "")
      .trim()
      .toUpperCase();
    if (semester.length > 30 || section.length > 30 || usnSearch.length > 20) {
      return res
        .status(400)
        .json({ message: "A student list filter exceeds its allowed length." });
    }

    const branchValues = getStudentBranchValues(hod.dept_code, hod.dept_name);
    const branchFilter = `UPPER(TRIM(sp.branch)) IN (${branchValues.map(() => "?").join(", ")})`;
    const [yearRows] = await db.query(
      `SELECT DISTINCT sp.enrolled_year
       FROM student_profiles sp
       WHERE ${branchFilter}
         AND sp.enrolled_year IS NOT NULL
         AND TRIM(sp.enrolled_year) <> ''
       ORDER BY CAST(sp.enrolled_year AS UNSIGNED) DESC`,
      branchValues,
    );

    let students = [];
    let total = 0;
    let totalPages = 0;
    let semesters = [];
    let sections = [];
    if (enrolledYear) {
      const cohortParams = [...branchValues, enrolledYear];
      const [cohortRows] = await db.query(
        `SELECT DISTINCT sp.current_semester, sp.section
         FROM student_profiles sp
         WHERE ${branchFilter} AND sp.enrolled_year = ?`,
        cohortParams,
      );
      semesters = [
        ...new Set(
          cohortRows.map((row) => row.current_semester).filter(Boolean),
        ),
      ].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      sections = [
        ...new Set(cohortRows.map((row) => row.section).filter(Boolean)),
      ].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

      const studentConditions = [`${branchFilter}`, "sp.enrolled_year = ?"];
      const studentParams = [...cohortParams];
      if (semester) {
        studentConditions.push("sp.current_semester = ?");
        studentParams.push(semester);
      }
      if (section) {
        studentConditions.push("sp.section = ?");
        studentParams.push(section);
      }
      if (usnSearch) {
        studentConditions.push("UPPER(sp.usn) LIKE ?");
        studentParams.push(`%${usnSearch}%`);
      }
      const studentWhere = studentConditions.join(" AND ");

      const [[countRow]] = await db.query(
        `SELECT COUNT(*) AS total
         FROM student_profiles sp
         WHERE ${studentWhere}`,
        studentParams,
      );
      total = countRow.total;
      totalPages = Math.ceil(total / pageSize);
      const page = totalPages ? Math.min(requestedPage, totalPages) : 1;
      const offset = (page - 1) * pageSize;

      const [studentRows] = await db.query(
        `SELECT sp.usn, sp.full_name, sp.email, sp.mobile_country_code, sp.mobile,
                sp.branch, sp.section, sp.current_semester, sp.academic_year,
                sp.enrolled_year, sp.program_type, sp.admission_quota, sp.dob,
                sp.gender, sp.blood_group, sp.religion, sp.caste, sp.category,
                sp.aadhaar_number, sp.place_of_stay, sp.student_ssid,
                sp.sslc_percentage, sp.studied_kannada_in_sslc, sp.puc_pcm_percentage,
                sp.diploma_percentage, sp.ug_cgpa, sp.puc_total_percentage, sp.abc_id,
                sp.address_line1, sp.city, sp.district, sp.state, sp.pincode,
                sp.pg_owner_name, sp.pg_contact_country_code, sp.pg_contact_number,
                sp.pg_address, sp.father_name, sp.father_occupation,
                sp.father_mobile_country_code, sp.father_mobile, sp.mother_name,
                sp.mother_occupation, sp.mother_mobile_country_code, sp.mother_mobile,
                sp.declaration_accepted
         FROM student_profiles sp
         WHERE ${studentWhere}
         ORDER BY sp.usn ASC
         LIMIT ? OFFSET ?`,
        [...studentParams, pageSize, offset],
      );
      students = studentRows;

      res.json({
        department: { deptCode: hod.dept_code, deptName: hod.dept_name },
        enrolledYears: yearRows.map((row) => row.enrolled_year),
        semesters,
        sections,
        students,
        pagination: { page, perPage: pageSize, total, totalPages },
      });
      return;
    }

    res.json({
      department: { deptCode: hod.dept_code, deptName: hod.dept_name },
      enrolledYears: yearRows.map((row) => row.enrolled_year),
      semesters,
      sections,
      students,
      pagination: { page: 1, perPage: pageSize, total, totalPages },
    });
  } catch (err) {
    console.error("Error fetching HOD student list:", err);
    res
      .status(500)
      .json({
        message: "Failed to fetch department students.",
        error: err.message,
      });
  }
};

exports.getHodAttendance = async (req, res) => {
  try {
    if (req.user?.role !== "hod") {
      return res.status(403).json({ message: "HOD access is required." });
    }

    const hodId = String(req.user.id || "")
      .trim()
      .toUpperCase();
    const [[hod]] = await db.query(
      `SELECT f.dept_code, d.dept_name
       FROM faculty f
       JOIN departments d ON d.dept_code = f.dept_code
       WHERE UPPER(f.faculty_id) = ? AND f.is_hod = TRUE
       LIMIT 1`,
      [hodId],
    );
    if (!hod) {
      return res
        .status(403)
        .json({
          message: "The signed-in HOD department could not be verified.",
        });
    }

    const academicYear = String(req.query.academicYear ?? "").trim();
    const semesterInput = String(req.query.semester ?? "").trim();
    const section = String(req.query.section ?? "").trim();

    if (!academicYear && !semesterInput && !section) {
      const branchValues = getStudentBranchValues(hod.dept_code, hod.dept_name);
      const [classes] = await db.query(
        `SELECT DISTINCT TRIM(sp.academic_year) AS academicYear,
                CAST(REPLACE(LOWER(TRIM(sp.current_semester)), 'semester', '') AS UNSIGNED) AS semester,
                UPPER(TRIM(sp.section)) AS section
         FROM student_profiles sp
         WHERE UPPER(TRIM(sp.branch)) IN (?)
           AND TRIM(sp.section) <> ''
         ORDER BY academicYear DESC, semester, section`,
        [branchValues],
      );
      return res.json({
        classes: classes.filter(
          (entry) =>
            isValidAcademicYear(entry.academicYear) &&
            entry.semester >= 1 &&
            entry.semester <= 8,
        ),
      });
    }

    if (
      !isValidAcademicYear(academicYear) ||
      !/^[1-8]$/.test(semesterInput) ||
      !section ||
      section.length > 30
    ) {
      return res
        .status(400)
        .json({
          message: "Select a valid academic year, semester, and section.",
        });
    }

    const semester = Number(semesterInput);
    const [roster, [subjects]] = await Promise.all([
      getRegisteredStudentsForSubject(db, hod, semester, section, academicYear),
      db.query(
        `SELECT DISTINCT UPPER(cs.subject_code) AS code, cs.subject_name AS name
         FROM curriculum_subject_allotments csa
         JOIN curriculum_subjects cs
           ON cs.id = csa.curriculum_subject_id AND cs.dept_code = csa.dept_code
         WHERE csa.dept_code = ? AND csa.academic_year = ? AND cs.semester = ?
           AND UPPER(TRIM(csa.section)) = UPPER(?)
         ORDER BY code`,
        [hod.dept_code, academicYear, semester, section],
      ),
    ]);

    const attendanceByUsn = new Map();
    if (roster.length > 0 && subjects.length > 0) {
      await ensureFacultyAssessmentTables();
      const [attendance] = await db.query(
        `SELECT UPPER(usn) AS usn, UPPER(subject_code) AS code,
                COUNT(*) AS recorded, SUM(status = 'P') AS present
         FROM faculty_attendance_records
         WHERE academic_year = ? AND semester = ? AND UPPER(TRIM(section)) = UPPER(?)
           AND subject_code IN (?) AND usn IN (?)
         GROUP BY UPPER(usn), UPPER(subject_code)`,
        [
          academicYear,
          semester,
          section,
          subjects.map(({ code }) => code),
          roster.map(({ usn }) => usn),
        ],
      );
      for (const { usn, code, recorded, present } of attendance) {
        if (!attendanceByUsn.has(usn)) attendanceByUsn.set(usn, new Map());
        attendanceByUsn
          .get(usn)
          .set(code, (Number(present) / Number(recorded)) * 100);
      }
    }

    return res.json({
      subjects,
      students: roster.map(({ usn, student_name }) => ({
        usn,
        name: student_name,
        percentages: subjects.map(
          ({ code }) => attendanceByUsn.get(usn)?.get(code) ?? 0,
        ),
      })),
    });
  } catch (error) {
    console.error("Error fetching HOD class attendance:", error);
    return res
      .status(500)
      .json({ message: "Failed to fetch class attendance." });
  }
};

// 3. Get Subjects for a Department & Semester
exports.getSubjects = async (req, res) => {
  try {
    const deptCode = (req.query.dept || "EC").toUpperCase();
    const semester = req.query.semester
      ? parseInt(req.query.semester, 10)
      : null;

    let query = "SELECT * FROM subjects WHERE dept_code = ?";
    const params = [deptCode];

    if (semester) {
      query += " AND semester = ?";
      params.push(semester);
    }

    query += " ORDER BY semester ASC, subject_code ASC";

    const [rows] = await db.query(query, params);
    res.json({ subjects: rows });
  } catch (err) {
    console.error("Error fetching subjects:", err);
    res
      .status(500)
      .json({ message: "Failed to fetch subjects", error: err.message });
  }
};

exports.getCurriculumSchemes = async (req, res) => {
  try {
    const deptCode = String(req.query.dept || "")
      .trim()
      .toUpperCase();
    if (!deptCode) {
      return res.status(400).json({ message: "Department code is required." });
    }

    const [rows] = await db.query(
      "SELECT scheme_year FROM curriculum_schemes WHERE dept_code = ? ORDER BY scheme_year DESC",
      [deptCode],
    );
    res.json({ schemes: rows.map((row) => row.scheme_year) });
  } catch (err) {
    console.error("Error fetching curriculum schemes:", err);
    res.status(500).json({
      message: "Failed to fetch curriculum schemes",
      error: err.message,
    });
  }
};

const normalizeLtpsTeachingHours = (rawValue) => {
  const cleaned = String(rawValue ?? "")
    .trim()
    .replace(/\s*:\s*/g, ":");
  const match = cleaned.match(/^(\d+):(\d+):(\d+):(\d+)$/);
  if (!match) return null;
  const parts = match.slice(1).map((part) => Number(part));
  if (
    parts.some((num) => !Number.isInteger(num) || num < 0 || num > 99) ||
    parts.reduce((sum, num) => sum + num, 0) < 1
  ) {
    return null;
  }
  return parts.join(":");
};

let curriculumTeachingHoursPromise;
const ensureCurriculumTeachingHoursColumn = async (runner = db) => {
  if (typeof runner?.query !== "function") return;
  if (!curriculumTeachingHoursPromise) {
    curriculumTeachingHoursPromise = (async () => {
      const [cols] = await runner.query(
        "SHOW COLUMNS FROM curriculum_subjects LIKE 'teaching_hours'",
      );
      const colType = String(cols?.[0]?.Type || "").toLowerCase();
      if (
        colType &&
        !colType.startsWith("varchar") &&
        !colType.startsWith("char") &&
        !colType.startsWith("text")
      ) {
        await runner.query(
          "ALTER TABLE curriculum_subjects MODIFY COLUMN teaching_hours VARCHAR(30) NOT NULL DEFAULT '0:0:0:0'",
        );
      }
    })().catch((error) => {
      curriculumTeachingHoursPromise = null;
      throw error;
    });
  }
  await curriculumTeachingHoursPromise;
};

exports.getCurriculumSubjects = async (req, res) => {
  try {
    const deptCode = String(req.query.dept || "")
      .trim()
      .toUpperCase();
    const schemeYear = String(req.query.schemeYear || "").trim();
    const semester = Number(req.query.semester);

    if (
      !deptCode ||
      !/^\d{2}$/.test(schemeYear) ||
      !Number.isInteger(semester) ||
      semester < 1 ||
      semester > 8
    ) {
      return res.status(400).json({
        message:
          "Department, a two-digit scheme year, and semester 1-8 are required.",
      });
    }

    await ensureCurriculumTeachingHoursColumn();
    const [rows] = await db.query(
      `SELECT id, dept_code, scheme_year, semester, subject_number, subject_code,
              subject_name, subject_category, teaching_hours, credits
       FROM curriculum_subjects
       WHERE dept_code = ? AND scheme_year = ? AND semester = ?
       ORDER BY subject_number ASC`,
      [deptCode, schemeYear, semester],
    );
    res.json({ subjects: rows });
  } catch (err) {
    console.error("Error fetching curriculum subjects:", err);
    res.status(500).json({
      message: "Failed to fetch curriculum subjects",
      error: err.message,
    });
  }
};

exports.createCurriculumSubject = async (req, res) => {
  let connection;
  try {
    const deptCode = String(req.body.deptCode || "")
      .trim()
      .toUpperCase();
    const schemeYear = String(req.body.schemeYear || "").trim();
    const semester = Number(req.body.semester);
    const subjectCode = String(req.body.subjectCode || "")
      .trim()
      .toUpperCase();
    const subjectName = String(req.body.subjectName || "").trim();
    const subjectCategory = String(req.body.subjectCategory || "").trim();
    const teachingHours = normalizeLtpsTeachingHours(req.body.teachingHours);
    const credits = Number(req.body.credits);

    if (
      !deptCode ||
      !/^\d{2}$/.test(schemeYear) ||
      !Number.isInteger(semester) ||
      semester < 1 ||
      semester > 8
    ) {
      return res.status(400).json({
        message:
          "Department, a two-digit scheme year, and semester 1-8 are required.",
      });
    }
    if (!subjectName || subjectName.length > 200) {
      return res.status(400).json({
        message:
          "Subject name is required and must be 200 characters or fewer.",
      });
    }
    if (!subjectCategories.includes(subjectCategory)) {
      return res
        .status(400)
        .json({ message: "Select a valid subject category." });
    }
    if (!teachingHours) {
      return res.status(400).json({
        message:
          "Teaching hours must be in L:T:P:S ratio format (for example 3:0:2:0).",
      });
    }
    if (!Number.isInteger(credits) || credits < 0) {
      return res
        .status(400)
        .json({ message: "Credits must be a non-negative whole number." });
    }

    if (!/^[A-Z0-9][A-Z0-9._/-]{0,19}$/.test(subjectCode)) {
      return res.status(400).json({
        message:
          "Enter a subject code up to 20 characters using letters, numbers, dots, hyphens, underscores, or slashes.",
      });
    }

    connection = await db.getConnection();
    await ensureCurriculumTeachingHoursColumn(connection);
    await connection.beginTransaction();
    await connection.query(
      `INSERT INTO curriculum_schemes (dept_code, scheme_year)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE scheme_year = VALUES(scheme_year)`,
      [deptCode, schemeYear],
    );
    // The scheme upsert holds its row lock until commit, serializing ordering allocation.
    const [[sequence]] = await connection.query(
      `SELECT COALESCE(MAX(subject_number), 0) + 1 AS nextNumber FROM curriculum_subjects
       WHERE dept_code = ? AND scheme_year = ? AND semester = ?`,
      [deptCode, schemeYear, semester],
    );
    const subjectNumber = Number(sequence.nextNumber);
    const [result] = await connection.query(
      `INSERT INTO curriculum_subjects
         (dept_code, scheme_year, semester, subject_number, subject_code,
          subject_name, subject_category, teaching_hours, credits)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        deptCode,
        schemeYear,
        semester,
        subjectNumber,
        subjectCode,
        subjectName,
        subjectCategory,
        teachingHours,
        credits,
      ],
    );
    await connection.commit();

    res.status(201).json({
      message: "Curriculum subject added successfully.",
      subject: {
        id: result.insertId,
        dept_code: deptCode,
        scheme_year: schemeYear,
        semester,
        subject_number: subjectNumber,
        subject_code: subjectCode,
        subject_name: subjectName,
        subject_category: subjectCategory,
        teaching_hours: teachingHours,
        credits,
      },
    });
  } catch (err) {
    if (connection) await connection.rollback();
    if (err.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        message:
          "That subject code already exists. Enter a unique subject code.",
      });
    }
    console.error("Error creating curriculum subject:", err);
    res.status(500).json({
      message: "Failed to add curriculum subject",
      error: err.message,
    });
  } finally {
    if (connection) connection.release();
  }
};

exports.bulkImportCurriculumSubjects = async (req, res) => {
  let connection;
  try {
    if (req.user?.role !== "hod") {
      return res.status(403).json({
        message: "Only the HOD can bulk import curriculum subjects.",
      });
    }

    const hodId = String(req.user.username || req.user.id || "")
      .trim()
      .toUpperCase();
    const [[hod]] = await db.query(
      `SELECT dept_code FROM faculty
       WHERE UPPER(faculty_id) = ? AND is_hod = TRUE
       LIMIT 1`,
      [hodId],
    );

    const deptCode = String(req.body.deptCode || "")
      .trim()
      .toUpperCase();
    if (!hod || hod.dept_code !== deptCode) {
      return res.status(403).json({
        message: "You can only import subject schemas for your own department.",
      });
    }

    const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
    if (rows.length === 0) {
      return res.status(400).json({
        message: "The uploaded Excel sheet contains no subject rows.",
      });
    }
    if (rows.length > 500) {
      return res.status(400).json({
        message: "Please upload 500 or fewer subject rows per batch.",
      });
    }

    connection = await db.getConnection();
    await ensureCurriculumTeachingHoursColumn(connection);
    await connection.beginTransaction();

    let inserted = 0;
    let updated = 0;
    const errors = [];
    const schemesTouched = new Set();

    for (let idx = 0; idx < rows.length; idx += 1) {
      const item = rows[idx] || {};
      const rowNum = Number(item.rowNumber) || idx + 2;
      const schemeYear = String(item.schemeYear ?? "").trim();
      const semester = Number(item.semester);
      const subjectCode = String(item.subjectCode ?? "")
        .trim()
        .toUpperCase();
      const subjectName = String(item.subjectName ?? "").trim();
      const rawCat = String(item.subjectCategory ?? "").trim();
      const subjectCategory =
        subjectCategories.find(
          (cat) => cat.toLowerCase() === rawCat.toLowerCase(),
        ) || "";
      const teachingHours = normalizeLtpsTeachingHours(
        String(item.teachingHours ?? "").replace(/\s*-\s*/g, ":"),
      );
      const credits = Number(item.credits);

      if (!/^\d{2}$/.test(schemeYear)) {
        errors.push({
          row: rowNum,
          subjectCode,
          message: `Row ${rowNum}: Scheme Year "${schemeYear}" must be 2 digits (e.g. 25).`,
        });
        continue;
      }
      if (!Number.isInteger(semester) || semester < 1 || semester > 8) {
        errors.push({
          row: rowNum,
          subjectCode,
          message: `Row ${rowNum}: Semester must be between 1 and 8.`,
        });
        continue;
      }
      if (!/^[A-Z0-9][A-Z0-9._/-]{0,19}$/.test(subjectCode)) {
        errors.push({
          row: rowNum,
          subjectCode,
          message: `Row ${rowNum}: Invalid Subject Code "${subjectCode || "(blank)"}".`,
        });
        continue;
      }
      if (!subjectName || subjectName.length > 200) {
        errors.push({
          row: rowNum,
          subjectCode,
          message: `Row ${rowNum}: Subject Name is required (max 200 characters).`,
        });
        continue;
      }
      if (!subjectCategory) {
        errors.push({
          row: rowNum,
          subjectCode,
          message: `Row ${rowNum}: Category "${rawCat}" must be one of ${subjectCategories.join(", ")}.`,
        });
        continue;
      }
      if (!teachingHours) {
        errors.push({
          row: rowNum,
          subjectCode,
          message: `Row ${rowNum}: Teaching Hours "${item.teachingHours}" must be in L:T:P:S format (e.g. 3:0:2:0).`,
        });
        continue;
      }
      if (!Number.isInteger(credits) || credits < 0) {
        errors.push({
          row: rowNum,
          subjectCode,
          message: `Row ${rowNum}: Credits must be a non-negative whole number.`,
        });
        continue;
      }

      await connection.query(
        `INSERT INTO curriculum_schemes (dept_code, scheme_year)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE scheme_year = VALUES(scheme_year)`,
        [deptCode, schemeYear],
      );

      const [[existing]] = await connection.query(
        `SELECT id, dept_code, scheme_year, semester, subject_number
         FROM curriculum_subjects
         WHERE UPPER(subject_code) = ?
         LIMIT 1`,
        [subjectCode],
      );

      if (existing) {
        if (String(existing.dept_code).toUpperCase() !== deptCode) {
          errors.push({
            row: rowNum,
            subjectCode,
            message: `Row ${rowNum}: Subject Code ${subjectCode} is already registered under department ${existing.dept_code}.`,
          });
          continue;
        }

        let subjectNumber = existing.subject_number;
        if (
          String(existing.scheme_year) !== schemeYear ||
          Number(existing.semester) !== semester
        ) {
          const [[sequence]] = await connection.query(
            `SELECT COALESCE(MAX(subject_number), 0) + 1 AS nextNumber
             FROM curriculum_subjects
             WHERE dept_code = ? AND scheme_year = ? AND semester = ?`,
            [deptCode, schemeYear, semester],
          );
          subjectNumber = Number(sequence.nextNumber);
        }

        await connection.query(
          `UPDATE curriculum_subjects
           SET scheme_year = ?, semester = ?, subject_number = ?,
               subject_name = ?, subject_category = ?, teaching_hours = ?, credits = ?
           WHERE id = ? AND dept_code = ?`,
          [
            schemeYear,
            semester,
            subjectNumber,
            subjectName,
            subjectCategory,
            teachingHours,
            credits,
            existing.id,
            deptCode,
          ],
        );
        updated += 1;
        schemesTouched.add(schemeYear);
      } else {
        const [[sequence]] = await connection.query(
          `SELECT COALESCE(MAX(subject_number), 0) + 1 AS nextNumber
           FROM curriculum_subjects
           WHERE dept_code = ? AND scheme_year = ? AND semester = ?`,
          [deptCode, schemeYear, semester],
        );
        const subjectNumber = Number(sequence.nextNumber);

        await connection.query(
          `INSERT INTO curriculum_subjects
             (dept_code, scheme_year, semester, subject_number, subject_code,
              subject_name, subject_category, teaching_hours, credits)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            deptCode,
            schemeYear,
            semester,
            subjectNumber,
            subjectCode,
            subjectName,
            subjectCategory,
            teachingHours,
            credits,
          ],
        );
        inserted += 1;
        schemesTouched.add(schemeYear);
      }
    }

    await connection.commit();
    const summary = {
      total: rows.length,
      inserted,
      updated,
      failed: errors.length,
      errors,
    };

    if (inserted === 0 && updated === 0 && errors.length > 0) {
      return res.status(400).json({
        message: errors[0].message,
        summary,
      });
    }

    return res.status(201).json({
      message: `Imported ${inserted + updated} subject schema record${inserted + updated === 1 ? "" : "s"} (${inserted} added, ${updated} updated${errors.length ? `, ${errors.length} skipped` : ""}).`,
      summary,
      schemesTouched: Array.from(schemesTouched),
    });
  } catch (err) {
    if (connection) await connection.rollback();
    console.error("Error bulk importing curriculum subjects:", err);
    return res.status(500).json({
      message: "Failed to bulk import curriculum subjects.",
      error: err.message,
    });
  } finally {
    if (connection) connection.release();
  }
};

exports.updateCurriculumSubject = async (req, res) => {
  let connection;
  try {
    const id = Number(req.params.id);
    const deptCode = String(req.body.deptCode || "")
      .trim()
      .toUpperCase();
    const schemeYear = String(req.body.schemeYear || "").trim();
    const semester = Number(req.body.semester);
    const subjectCode = String(req.body.subjectCode || "")
      .trim()
      .toUpperCase();
    const subjectName = String(req.body.subjectName || "").trim();
    const subjectCategory = String(req.body.subjectCategory || "").trim();
    const teachingHours = normalizeLtpsTeachingHours(req.body.teachingHours);
    const credits = Number(req.body.credits);

    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({ message: "Valid subject ID is required." });
    }
    if (
      !deptCode ||
      !/^\d{2}$/.test(schemeYear) ||
      !Number.isInteger(semester) ||
      semester < 1 ||
      semester > 8
    ) {
      return res.status(400).json({
        message:
          "Department, a two-digit scheme year, and semester 1-8 are required.",
      });
    }
    if (!subjectName || subjectName.length > 200) {
      return res.status(400).json({
        message:
          "Subject name is required and must be 200 characters or fewer.",
      });
    }
    if (!subjectCategories.includes(subjectCategory)) {
      return res
        .status(400)
        .json({ message: "Select a valid subject category." });
    }
    if (!teachingHours) {
      return res.status(400).json({
        message:
          "Teaching hours must be in L:T:P:S ratio format (for example 3:0:2:0).",
      });
    }
    if (!Number.isInteger(credits) || credits < 0) {
      return res
        .status(400)
        .json({ message: "Credits must be a non-negative whole number." });
    }
    if (!/^[A-Z0-9][A-Z0-9._/-]{0,19}$/.test(subjectCode)) {
      return res.status(400).json({
        message:
          "Enter a subject code up to 20 characters using letters, numbers, dots, hyphens, underscores, or slashes.",
      });
    }

    connection = await db.getConnection();
    await ensureCurriculumTeachingHoursColumn(connection);
    await connection.beginTransaction();

    const [[existing]] = await connection.query(
      `SELECT id, subject_number, scheme_year, semester
       FROM curriculum_subjects
       WHERE id = ? AND dept_code = ?`,
      [id, deptCode],
    );
    if (!existing) {
      await connection.rollback();
      return res.status(404).json({ message: "Curriculum subject not found." });
    }

    await connection.query(
      `INSERT INTO curriculum_schemes (dept_code, scheme_year)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE scheme_year = VALUES(scheme_year)`,
      [deptCode, schemeYear],
    );

    let subjectNumber = existing.subject_number;
    if (
      String(existing.scheme_year) !== schemeYear ||
      Number(existing.semester) !== semester
    ) {
      const [[sequence]] = await connection.query(
        `SELECT COALESCE(MAX(subject_number), 0) + 1 AS nextNumber
         FROM curriculum_subjects
         WHERE dept_code = ? AND scheme_year = ? AND semester = ?`,
        [deptCode, schemeYear, semester],
      );
      subjectNumber = Number(sequence.nextNumber);
    }

    await connection.query(
      `UPDATE curriculum_subjects
       SET scheme_year = ?, semester = ?, subject_number = ?, subject_code = ?,
           subject_name = ?, subject_category = ?, teaching_hours = ?, credits = ?
       WHERE id = ? AND dept_code = ?`,
      [
        schemeYear,
        semester,
        subjectNumber,
        subjectCode,
        subjectName,
        subjectCategory,
        teachingHours,
        credits,
        id,
        deptCode,
      ],
    );
    await connection.commit();

    return res.json({
      message: "Curriculum subject updated successfully.",
      subject: {
        id,
        dept_code: deptCode,
        scheme_year: schemeYear,
        semester,
        subject_number: subjectNumber,
        subject_code: subjectCode,
        subject_name: subjectName,
        subject_category: subjectCategory,
        teaching_hours: teachingHours,
        credits,
      },
    });
  } catch (err) {
    if (connection) await connection.rollback();
    if (err.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        message:
          "That subject code already exists. Enter a unique subject code.",
      });
    }
    console.error("Error updating curriculum subject:", err);
    return res.status(500).json({
      message: "Failed to update curriculum subject",
      error: err.message,
    });
  } finally {
    if (connection) connection.release();
  }
};

// 4. Get Current Subject Allocations for Semester & Section
exports.getAllocations = async (req, res) => {
  try {
    const deptCode = (req.query.dept || "EC").toUpperCase();
    const semester = parseInt(req.query.semester || "3", 10);
    const section = req.query.section || "Section A";
    const academicYear = req.query.academicYear || "2026-27";

    const [rows] = await db.query(
      `SELECT s.id as subject_id, s.subject_code, s.subject_name, s.semester, s.credits, s.subject_type,
              sa.id as allocation_id, sa.section, sa.academic_year, sa.allocated_at,
              sa.faculty_id,
              COALESCE(NULLIF(CONCAT_WS(' ', NULLIF(fp.title, ''), fp.full_name), ''), sa.faculty_id) AS faculty_name,
              fp.designation AS faculty_designation
       FROM subjects s
       LEFT JOIN subject_allocations sa ON s.subject_code = sa.subject_code
            AND sa.semester = ? AND sa.section = ? AND sa.academic_year = ?
       LEFT JOIN faculty_profiles fp ON sa.faculty_id = fp.faculty_id
       WHERE s.dept_code = ? AND s.semester = ?
       ORDER BY s.subject_code ASC`,
      [semester, section, academicYear, deptCode, semester],
    );

    res.json({
      deptCode,
      semester,
      section,
      academicYear,
      allocations: rows,
    });
  } catch (err) {
    console.error("Error fetching allocations:", err);
    res
      .status(500)
      .json({ message: "Failed to fetch allocations", error: err.message });
  }
};

// 5. Save / Upsert Subject Allocations (HOD mapping)
exports.saveAllocations = async (req, res) => {
  let connection;
  try {
    const dept = String(req.body.deptCode || req.body.dept_code || "EC")
      .trim()
      .toUpperCase();
    const semester = req.body.semester;
    const section = req.body.section || "Section A";
    const academicYear =
      req.body.academicYear || req.body.academic_year || "2026-27";
    const allocatedBy =
      req.body.allocatedBy || req.body.allocated_by || req.user?.username || "HODXY";
    const assignmentsList = req.body.assignments || req.body.allocations || [];

    if (!semester || !Array.isArray(assignmentsList)) {
      return res
        .status(400)
        .json({ message: "Semester and assignments array are required." });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    for (const item of assignmentsList) {
      const subject_code = item.subject_code || item.subjectCode;
      const faculty_id = item.faculty_id || item.facultyId;

      if (!subject_code) continue;

      if (!faculty_id) {
        // If unassigned, delete any existing allocation
        await connection.query(
          `DELETE FROM subject_allocations
           WHERE dept_code = ? AND semester = ? AND section = ? AND subject_code = ? AND academic_year = ?`,
          [dept, semester, section, subject_code, academicYear],
        );
      } else {
        const facultyId = String(faculty_id).trim().toUpperCase();
        const faculty = await findFacultyProfile(dept, facultyId, connection);
        if (!faculty) {
          await connection.rollback();
          return res.status(400).json({
            message: "The selected faculty ID is not in this department.",
          });
        }

        // Upsert allocation
        await connection.query(
          `INSERT INTO subject_allocations (dept_code, semester, section, subject_code, faculty_id, academic_year, allocated_by)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             faculty_id = VALUES(faculty_id),
             allocated_by = VALUES(allocated_by),
             allocated_at = CURRENT_TIMESTAMP`,
          [
            dept,
            semester,
            section,
            subject_code,
            facultyId,
            academicYear,
            allocatedBy,
          ],
        );
      }
    }

    await connection.commit();
    res.json({ message: "Subject allocations saved successfully." });
  } catch (err) {
    if (connection) await connection.rollback();
    console.error("Error saving allocations:", err);
    res.status(500).json({
      message: "Failed to save subject allocations",
      error: err.message,
    });
  } finally {
    if (connection) connection.release();
  }
};

// 6. Get Curriculum Subjects Assigned to a Specific Faculty
// 6. List subject allotments for a department and academic year
exports.getSubjectAllotments = async (req, res) => {
  try {
    const deptCode = String(req.query.dept || "")
      .trim()
      .toUpperCase();
    const academicYear = String(req.query.academicYear || "").trim();

    if (!deptCode || !isValidAcademicYear(academicYear)) {
      return res.status(400).json({
        message: "Department and academic year in YYYY-YY format are required.",
      });
    }

    const [legacyRows] = await db.query(
      `SELECT sa.id AS allocation_id, sa.academic_year, sa.teaching_hours,
              ${legacyFacultyCountSql()} AS assigned_faculty_count,
              sa.semester, sa.section, sa.faculty_id, NULL AS scheme_year,
              NULL AS curriculum_subject_id,
              COALESCE(NULLIF(CONCAT_WS(' ', NULLIF(fp.title, ''), fp.full_name), ''), sa.faculty_id) AS faculty_name,
              fp.designation AS faculty_designation,
              s.subject_code, s.subject_name, s.subject_type AS subject_category, s.credits
       FROM subject_allocations sa
       LEFT JOIN faculty_profiles fp ON sa.faculty_id = fp.faculty_id
       JOIN subjects s ON sa.subject_code = s.subject_code
       WHERE sa.dept_code = ? AND sa.academic_year = ?
      `,
      [deptCode, academicYear],
    );
    const [curriculumRows] = await db.query(
      `SELECT csa.id AS allocation_id, csa.academic_year, cs.teaching_hours,
              ${curriculumFacultyCountSql()} AS assigned_faculty_count,
              cs.semester, csa.section, csa.faculty_id, cs.scheme_year,
              cs.id AS curriculum_subject_id,
              COALESCE(NULLIF(CONCAT_WS(' ', NULLIF(fp.title, ''), fp.full_name), ''), csa.faculty_id) AS faculty_name,
              fp.designation AS faculty_designation,
              cs.subject_code, cs.subject_name,
              cs.subject_category, cs.credits
       FROM curriculum_subject_allotments csa
       JOIN curriculum_subjects cs ON csa.curriculum_subject_id = cs.id
       LEFT JOIN faculty_profiles fp ON csa.faculty_id = fp.faculty_id
       WHERE csa.dept_code = ? AND csa.academic_year = ?`,
      [deptCode, academicYear],
    );
    const rows = [...legacyRows, ...curriculumRows].sort(
      (a, b) =>
        String(a.faculty_name).localeCompare(String(b.faculty_name)) ||
        String(a.subject_code).localeCompare(String(b.subject_code)),
    );

    res.set("Cache-Control", "no-store");
    res.json({ deptCode, academicYear, allotments: rows.map(withFacultyWorkload) });
  } catch (err) {
    console.error("Error fetching subject allotments:", err);
    res.status(500).json({
      message: "Failed to fetch subject allotments",
      error: err.message,
    });
  }
};

// 7. Add or update one faculty-subject allotment
exports.createSubjectAllotment = async (req, res) => {
  try {
    const deptCode = String(req.body.deptCode || req.body.dept_code || "")
      .trim()
      .toUpperCase();
    const academicYear = String(
      req.body.academicYear || req.body.academic_year || "",
    ).trim();
    const facultyId = String(req.body.facultyId || req.body.faculty_id || "")
      .trim()
      .toUpperCase();
    const schemeYear = String(req.body.schemeYear || "").trim();
    const semester = Number(req.body.semester);
    const section = String(req.body.section || "").trim();
    const curriculumSubjectId = Number(req.body.curriculumSubjectId);
    const allocatedBy = String(
      req.body.allocatedBy || req.body.allocated_by || `HOD_${deptCode}`,
    ).trim();

    if (
      !deptCode ||
      !isValidAcademicYear(academicYear) ||
      !facultyId ||
      !/^\d{2}$/.test(schemeYear) ||
      !Number.isInteger(semester) ||
      semester < 1 ||
      semester > 8 ||
      !Number.isInteger(curriculumSubjectId) ||
      curriculumSubjectId < 1 ||
      !section ||
      section.length > 20
    ) {
      return res.status(400).json({
        message:
          "Department, academic year, faculty ID, scheme, semester, section, and curriculum subject are required.",
      });
    }

    const faculty = await findFacultyProfile(deptCode, facultyId);
    if (!faculty) {
      return res.status(400).json({
        message: "The selected faculty ID is not in this department.",
      });
    }

    const [[subject]] = await db.query(
      `SELECT id, subject_code, semester
       FROM curriculum_subjects
       WHERE id = ? AND dept_code = ? AND scheme_year = ? AND semester = ?`,
      [curriculumSubjectId, deptCode, schemeYear, semester],
    );
    if (!subject) {
      return res.status(400).json({
        message:
          "The selected subject does not match this department, scheme, or semester.",
      });
    }

    await db.query(
      `INSERT INTO curriculum_subject_allotments
         (dept_code, curriculum_subject_id, faculty_id, academic_year, section, allocated_by)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         allocated_by = VALUES(allocated_by),
         allocated_at = CURRENT_TIMESTAMP`,
      [deptCode, subject.id, facultyId, academicYear, section, allocatedBy],
    );

    res.status(201).json({ message: "Subject allotment saved successfully." });
  } catch (err) {
    console.error("Error saving subject allotment:", err);
    res.status(500).json({
      message: "Failed to save subject allotment",
      error: err.message,
    });
  }
};

exports.bulkCreateSubjectAllotments = async (req, res) => {
  let connection;
  try {
    const deptCode = String(req.body.deptCode || req.body.dept_code || "")
      .trim()
      .toUpperCase();
    const allocatedBy = String(
      req.body.allocatedBy || req.body.allocated_by || `HOD_${deptCode}`,
    ).trim();
    const rows = Array.isArray(req.body.rows) ? req.body.rows : [];

    if (!deptCode) {
      return res.status(400).json({ message: "Department is required." });
    }
    if (rows.length === 0) {
      return res.status(400).json({
        message: "The uploaded Excel sheet contains no allotment rows.",
      });
    }
    if (rows.length > 500) {
      return res.status(400).json({
        message: "Please upload 500 or fewer allotment rows per batch.",
      });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [deptSubjects] = await connection.query(
      `SELECT id, scheme_year, semester, UPPER(subject_code) AS subject_code
       FROM curriculum_subjects
       WHERE dept_code = ?`,
      [deptCode],
    );
    const subjectByCode = new Map(
      deptSubjects.map((s) => [s.subject_code, s]),
    );
    const facultyCache = new Map();

    let saved = 0;
    const errors = [];

    for (let idx = 0; idx < rows.length; idx += 1) {
      const item = rows[idx] || {};
      const rowNum = Number(item.rowNumber) || idx + 2;
      const academicYear = String(item.academicYear ?? "").trim();
      const facultyId = String(item.facultyId ?? "")
        .trim()
        .toUpperCase();
      const schemeYear = String(item.schemeYear ?? "").trim();
      const rawSemester = item.semester;
      const hasSemester =
        rawSemester !== undefined &&
        rawSemester !== null &&
        String(rawSemester).trim() !== "";
      const semester = hasSemester ? Number(rawSemester) : null;
      const section = String(item.section ?? "").trim();
      const subjectCode = String(item.subjectCode ?? "")
        .trim()
        .toUpperCase();

      if (!isValidAcademicYear(academicYear)) {
        errors.push({
          row: rowNum,
          message: `Row ${rowNum}: Academic Year "${academicYear}" must be in YYYY-YY format (e.g. 2026-27).`,
        });
        continue;
      }
      if (!facultyId) {
        errors.push({
          row: rowNum,
          message: `Row ${rowNum}: Faculty ID is required.`,
        });
        continue;
      }
      if (!section || section.length > 20) {
        errors.push({
          row: rowNum,
          message: `Row ${rowNum}: Section is required (max 20 characters).`,
        });
        continue;
      }
      if (!subjectCode) {
        errors.push({
          row: rowNum,
          message: `Row ${rowNum}: Subject Code is required.`,
        });
        continue;
      }
      if (schemeYear && !/^\d{2}$/.test(schemeYear)) {
        errors.push({
          row: rowNum,
          message: `Row ${rowNum}: Scheme Year "${schemeYear}" must be 2 digits.`,
        });
        continue;
      }
      if (
        hasSemester &&
        (!Number.isInteger(semester) || semester < 1 || semester > 8)
      ) {
        errors.push({
          row: rowNum,
          message: `Row ${rowNum}: Semester must be between 1 and 8.`,
        });
        continue;
      }

      if (!facultyCache.has(facultyId)) {
        const foundFaculty = await findFacultyProfile(
          deptCode,
          facultyId,
          connection,
        );
        facultyCache.set(facultyId, foundFaculty);
      }
      const faculty = facultyCache.get(facultyId);
      if (!faculty) {
        errors.push({
          row: rowNum,
          message: `Row ${rowNum}: Faculty ID ${facultyId} is not registered in department ${deptCode}.`,
        });
        continue;
      }

      const subject = subjectByCode.get(subjectCode);
      if (!subject) {
        errors.push({
          row: rowNum,
          message: `Row ${rowNum}: Subject Code ${subjectCode} not found in department ${deptCode} schema.`,
        });
        continue;
      }
      if (schemeYear && String(subject.scheme_year) !== schemeYear) {
        errors.push({
          row: rowNum,
          message: `Row ${rowNum}: ${subjectCode} belongs to Scheme ${subject.scheme_year}, not Scheme ${schemeYear}.`,
        });
        continue;
      }
      if (hasSemester && Number(subject.semester) !== semester) {
        errors.push({
          row: rowNum,
          message: `Row ${rowNum}: ${subjectCode} belongs to Semester ${subject.semester}, not Semester ${semester}.`,
        });
        continue;
      }

      await connection.query(
        `INSERT INTO curriculum_subject_allotments
           (dept_code, curriculum_subject_id, faculty_id, academic_year, section, allocated_by)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           allocated_by = VALUES(allocated_by),
           allocated_at = CURRENT_TIMESTAMP`,
        [deptCode, subject.id, facultyId, academicYear, section, allocatedBy],
      );
      saved += 1;
    }

    await connection.commit();
    const summary = {
      total: rows.length,
      saved,
      failed: errors.length,
      errors,
    };

    if (saved === 0 && errors.length > 0) {
      return res.status(400).json({
        message: errors[0].message,
        summary,
      });
    }

    return res.status(201).json({
      message: `Imported ${saved} subject allotment${saved === 1 ? "" : "s"}${errors.length ? ` (${errors.length} skipped)` : ""}.`,
      summary,
    });
  } catch (err) {
    if (connection) await connection.rollback();
    console.error("Error bulk saving subject allotments:", err);
    return res.status(500).json({
      message: "Failed to bulk save subject allotments.",
      error: err.message,
    });
  } finally {
    if (connection) connection.release();
  }
};

// Get Subjects Assigned to a Specific Faculty
exports.getFacultyAssignedSubjects = async (req, res) => {
  try {
    if (req.user?.role !== "faculty") {
      return res.status(403).json({ message: "Faculty access is required." });
    }

    const facultyId = String(req.user.username || "")
      .trim()
      .toUpperCase();

    if (!facultyId) {
      return res.status(400).json({
        message: "Faculty identity is missing from the authenticated account.",
      });
    }

    // Fetch faculty profile information
    const [facultyInfo] = await db.query(
      `SELECT
          fp.faculty_id,
          CONCAT_WS(' ', NULLIF(fp.title, ''), fp.full_name) AS name,
          d.dept_code,
          fp.designation,
          u.email,
          CASE
            WHEN UPPER(fp.designation) LIKE '%HOD%' THEN TRUE
            ELSE FALSE
          END AS is_hod
       FROM faculty_profiles fp
       JOIN users u
         ON u.id = fp.user_id
        AND u.role = 'faculty'
       JOIN departments d ON (
         UPPER(TRIM(fp.department)) = UPPER(TRIM(d.dept_name))
         OR (
           d.dept_code = 'BSH'
           AND UPPER(TRIM(fp.department)) IN (
             'BASIC SCIENCE & HUMANITIES (PHYSICS)',
             'BASIC SCIENCE & HUMANITIES (CHEMISTRY)',
             'BASIC SCIENCE & HUMANITIES (MATHEMATICS)'
           )
         )
         OR (
           d.dept_code = 'MBA'
           AND UPPER(TRIM(fp.department)) =
             'MASTER OF BUSINESS ADMINISTRATION (MBA)'
         )
         OR (
           d.dept_code = 'MCA'
           AND UPPER(TRIM(fp.department)) =
             'MASTER OF COMPUTER APPLICATIONS (MCA)'
         )
       )
       WHERE fp.faculty_id = ?
       LIMIT 1`,
      [facultyId],
    );

    if (facultyInfo.length === 0) {
      return res.status(404).json({
        message: "Faculty not found.",
      });
    }

    // Fetch curriculum subjects assigned to faculty
    const [assignedRows] = await db.query(
      `SELECT
          csa.id AS allocation_id,
          cs.semester,
          csa.section,
          csa.academic_year,
          csa.allocated_at,
          csa.dept_code,
          cs.scheme_year,
          cs.subject_code,
          cs.subject_name,
          cs.credits,
          cs.subject_category AS subject_type,
          cs.teaching_hours,
          ${curriculumFacultyCountSql()} AS assigned_faculty_count,
          d.dept_name
       FROM curriculum_subject_allotments csa
       JOIN curriculum_subjects cs
         ON cs.id = csa.curriculum_subject_id
        AND cs.dept_code = csa.dept_code
       JOIN departments d
         ON d.dept_code = csa.dept_code
       WHERE UPPER(csa.faculty_id) = ?
       ORDER BY
          csa.academic_year DESC,
          cs.semester ASC,
          csa.section ASC,
          cs.subject_code ASC`,
      [facultyId],
    );

    res.set("Cache-Control", "no-store");
    return res.json({
      faculty: facultyInfo[0],
      assignedSubjects: assignedRows.map(withFacultyWorkload),
    });
  } catch (err) {
    console.error("Error fetching faculty subjects:", err);

    return res.status(500).json({
      message: "Failed to fetch assigned subjects",
      error: err.message,
    });
  }
};

// 7. Fetch the enrolled students for one faculty subject allocation
exports.getFacultySubjectRoster = async (req, res) => {
  try {
    if (req.user?.role !== "faculty") {
      return res.status(403).json({ message: "Faculty access is required." });
    }

    await ensureFacultyAssessmentTables();
    const facultyId = String(req.user.username || "")
      .trim()
      .toUpperCase();
    const subjectCode = (req.query.subject_code || "").trim().toUpperCase();
    const semester = Number.parseInt(req.query.semester, 10);
    const section = (req.query.section || "").trim();
    const academicYear = (req.query.academic_year || "").trim();
    const attendanceDate = String(req.query.attendance_date || "").trim();

    if (
      !facultyId ||
      !subjectCode ||
      !Number.isInteger(semester) ||
      !section ||
      !academicYear ||
      !isValidDate(attendanceDate)
    ) {
      return res.status(400).json({
        message:
          "Subject, semester, section, academic year, and attendance date are required.",
      });
    }

    if (attendanceDate > attendanceClock().date) {
      return res
        .status(400)
        .json({ message: "Attendance cannot be fetched for a future date." });
    }

    const allocation = await getFacultySubjectAllocation(
      db,
      facultyId,
      subjectCode,
      semester,
      section,
      academicYear,
    );
    if (!allocation) {
      return res
        .status(404)
        .json({ message: "This subject is not assigned to the faculty." });
    }

    const students = await getRegisteredStudentsForSubject(
      db,
      allocation,
      semester,
      section,
      academicYear,
    );
    const [attendanceRows] = await db.query(
      `SELECT UPPER(usn) AS usn,
              COUNT(*) AS recorded_periods,
              ROUND(
                100 * SUM(CASE WHEN status = 'P' THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0),
                1
              ) AS attendance_percentage,
              MAX(CASE WHEN attendance_date = ? AND period = 1 THEN status END) AS period_1,
              MAX(CASE WHEN attendance_date = ? AND period = 2 THEN status END) AS period_2,
              MAX(CASE WHEN attendance_date = ? AND period = 3 THEN status END) AS period_3,
              MAX(CASE WHEN attendance_date = ? AND period = 4 THEN status END) AS period_4,
              MAX(CASE WHEN attendance_date = ? AND period = 5 THEN status END) AS period_5,
              MAX(CASE WHEN attendance_date = ? AND period = 6 THEN status END) AS period_6,
              MAX(CASE WHEN attendance_date = ? AND period = 7 THEN status END) AS period_7
       FROM faculty_attendance_records
       WHERE academic_year = ? AND semester = ? AND section = ? AND subject_code = ?
       GROUP BY UPPER(usn)`,
      [
        attendanceDate,
        attendanceDate,
        attendanceDate,
        attendanceDate,
        attendanceDate,
        attendanceDate,
        attendanceDate,
        academicYear,
        semester,
        section,
        subjectCode,
      ],
    );
    const [iaRows] = await db.query(
      `SELECT UPPER(usn) AS usn, ia1, ia2, task1, task2, final_ia, external
       FROM faculty_ia_marks
       WHERE academic_year = ? AND semester = ? AND section = ? AND subject_code = ?`,
      [academicYear, semester, section, subjectCode],
    );
    const attendanceByUsn = new Map(
      attendanceRows.map((row) => [row.usn, row]),
    );
    const iaByUsn = new Map(iaRows.map((row) => [row.usn, row]));

    res.json({
      facultyId,
      subjectCode,
      semester,
      section,
      academicYear,
      attendanceDate,
      students: students.map((student) => {
        const attendance = attendanceByUsn.get(student.usn);
        const marks = iaByUsn.get(student.usn);
        return {
          studentId: student.usn,
          studentName: student.student_name,
          attendanceByPeriod: attendance
            ? [
                attendance.period_1,
                attendance.period_2,
                attendance.period_3,
                attendance.period_4,
                attendance.period_5,
                attendance.period_6,
                attendance.period_7,
              ]
            : [],
          attendancePeriodCount: Number(attendance?.recorded_periods || 0),
          attendancePercent:
            attendance?.attendance_percentage == null
              ? null
              : Number(attendance.attendance_percentage),
          iaMarks: marks
            ? {
                ia1: marks.ia1,
                ia2: marks.ia2,
                task1: marks.task1,
                task2: marks.task2,
                finalIa: marks.final_ia,
                external: marks.external,
              }
            : null,
        };
      }),
    });
  } catch (err) {
    console.error("Error fetching faculty subject roster:", err);
    res.status(500).json({
      message: "Failed to fetch enrolled students for this subject.",
      error: err.message,
    });
  }
};

exports.getFacultyAttendanceReport = async (req, res) => {
  try {
    if (req.user?.role !== "faculty") {
      return res.status(403).json({ message: "Faculty access is required." });
    }

    await ensureFacultyAssessmentTables();
    const facultyId = String(req.user.username || req.user.id || "")
      .trim()
      .toUpperCase();
    const subjectCode = (req.query.subject_code || "").trim().toUpperCase();
    const semester = Number.parseInt(req.query.semester, 10);
    const section = (req.query.section || "").trim();
    const academicYear = (req.query.academic_year || "").trim();
    const fromDate = (req.query.from_date || "").trim();
    const toDate = (req.query.to_date || "").trim();

    if (
      !facultyId ||
      !subjectCode ||
      !Number.isInteger(semester) ||
      !section ||
      !academicYear
    ) {
      return res.status(400).json({
        message: "Academic year, semester, section, and subject are required.",
      });
    }
    if ((fromDate && !isValidDate(fromDate)) || (toDate && !isValidDate(toDate))) {
      return res.status(400).json({
        message: "From Date and To Date must be valid YYYY-MM-DD dates.",
      });
    }
    if (fromDate && toDate && toDate < fromDate) {
      return res.status(400).json({
        message: "To Date cannot be earlier than From Date.",
      });
    }

    const allocation = await getFacultySubjectAllocation(
      db,
      facultyId,
      subjectCode,
      semester,
      section,
      academicYear,
    );
    if (!allocation) {
      return res
        .status(404)
        .json({ message: "This subject is not assigned to the faculty." });
    }

    const students = await getRegisteredStudentsForSubject(
      db,
      allocation,
      semester,
      section,
      academicYear,
    );
    const whereClauses = [
      "academic_year = ?",
      "semester = ?",
      "section = ?",
      "subject_code = ?",
    ];
    const whereParams = [academicYear, semester, section, subjectCode];
    if (fromDate) {
      whereClauses.push("attendance_date >= ?");
      whereParams.push(fromDate);
    }
    if (toDate) {
      whereClauses.push("attendance_date <= ?");
      whereParams.push(toDate);
    }
    const whereSql = whereClauses.join(" AND ");

    const [summaryRows] = await db.query(
      `SELECT UPPER(usn) AS usn,
              COUNT(*) AS total_periods,
              SUM(CASE WHEN status = 'P' THEN 1 ELSE 0 END) AS present_periods,
              SUM(CASE WHEN status = 'A' THEN 1 ELSE 0 END) AS absent_periods,
              ROUND(
                100 * SUM(CASE WHEN status = 'P' THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0),
                1
              ) AS attendance_percentage
       FROM faculty_attendance_records
       WHERE ${whereSql}
       GROUP BY UPPER(usn)`,
      whereParams,
    );
    const [detailRows] = await db.query(
      `SELECT DATE_FORMAT(attendance_date, '%Y-%m-%d') AS attendance_date,
              period,
              UPPER(usn) AS usn,
              subject_code,
              subject_name,
              status
       FROM faculty_attendance_records
       WHERE ${whereSql}
       ORDER BY attendance_date DESC, period ASC, usn ASC`,
      whereParams,
    );

    const summaryByUsn = new Map(summaryRows.map((row) => [row.usn, row]));
    const studentNamesByUsn = new Map(
      students.map((student) => [student.usn, student.student_name]),
    );

    return res.json({
      facultyId,
      subjectCode,
      subjectName: allocation.subject_name || "",
      semester,
      section,
      academicYear,
      fromDate: fromDate || null,
      toDate: toDate || null,
      students: students.map((student) => {
        const stats = summaryByUsn.get(student.usn);
        const totalClasses = Number(stats?.total_periods || 0);
        const attendedClasses = Number(stats?.present_periods || 0);
        const absentClasses = Number(stats?.absent_periods || 0);
        return {
          studentId: student.usn,
          studentName: student.student_name,
          totalClasses,
          attendedClasses,
          absentClasses,
          attendancePercent:
            stats?.attendance_percentage == null
              ? null
              : Number(stats.attendance_percentage),
        };
      }),
      records: detailRows.map((row) => ({
        attendanceDate: row.attendance_date,
        period: Number(row.period),
        usn: row.usn,
        studentName: studentNamesByUsn.get(row.usn) || row.usn,
        subjectCode: row.subject_code,
        subjectName: row.subject_name || allocation.subject_name || "",
        status: row.status === "P" ? "Present" : "Absent",
      })),
    });
  } catch (err) {
    console.error("Error fetching faculty attendance report:", err);
    return res.status(500).json({
      message: "Failed to fetch attendance report.",
      error: err.message,
    });
  }
};

exports.getFacultyAttendanceRegister = async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  try {
    const service = createAttendanceRegisterService({ db, ensureTables: ensureFacultyAssessmentTables,
      ensureBatchTables: ensurePracticalBatchTables,
      getAllocation: getFacultySubjectAllocation, getStudents: getRegisteredStudentsForSubject });
    return res.json(await service.load(req.user, req.query));
  } catch (error) {
    if (!error.status) console.error("Attendance register failed:", error.code || error.name);
    return res.status(error.status || 500).json({ message: error.status ? error.message : "Unable to load the attendance register." });
  }
};

exports.submitFacultyAttendance = async (req, res) => {
  let connection;
  let transactionStarted = false;
  try {
    if (req.user?.role !== "faculty") {
      return res.status(403).json({ message: "Faculty access is required." });
    }

    await ensureFacultyAssessmentTables();
    const facultyId = String(req.user.username || "")
      .trim()
      .toUpperCase();
    const subjectCode = String(req.body.subjectCode || "")
      .trim()
      .toUpperCase();
    const academicYear = String(req.body.academicYear || "").trim();
    const semester = Number(req.body.semester);
    const section = String(req.body.section || "").trim();
    const attendanceDate = String(req.body.attendanceDate || "").trim();
    const period = Number(req.body.period);
    let sessionType = ["Theory", "Lab"].includes(req.body.sessionType)
      ? req.body.sessionType
      : "";
    const requestedHours =
      sessionType === "Lab" && req.body.hours !== undefined
        ? Number(req.body.hours)
        : 1;
    const submittedStudents = Array.isArray(req.body.students)
      ? req.body.students
      : [];

    if (
      !facultyId ||
      !subjectCode ||
      !isValidAcademicYear(academicYear) ||
      !Number.isInteger(semester) ||
      semester < 1 ||
      semester > 8 ||
      !section ||
      !isValidDate(attendanceDate) ||
      !Number.isInteger(period) ||
      period < 1 ||
      period > 7 ||
      !Number.isInteger(requestedHours) ||
      requestedHours < 1 ||
      requestedHours > 3 ||
      submittedStudents.length === 0
    ) {
      return res.status(400).json({
        message:
          "Subject, academic year, semester, section, date, period, and attendance records are required.",
      });
    }

    const targetPeriods = Array.from(
      { length: Math.min(requestedHours, 7 - period + 1) },
      (_, index) => period + index,
    );

    const windowError = attendanceWindowError(attendanceDate, period);
    if (windowError) return res.status(400).json({ message: windowError });

    const allocation = await getFacultySubjectAllocation(
      db,
      facultyId,
      subjectCode,
      semester,
      section,
      academicYear,
    );
    if (!allocation) {
      return res
        .status(403)
        .json({ message: "This subject is not assigned to the faculty." });
    }

    const types = subjectSessionTypes(allocation.subject_category, allocation.subject_name);
    sessionType = sessionType || (types.length === 1 ? types[0] : "");
    const batchId = req.body.practicalBatchId ? Number(req.body.practicalBatchId) : 0;
    const experimentLabel = String(req.body.experimentLabel || "").trim();
    const plannedTopic = String(req.body.plannedTopic || "").trim();
    const actualTopic = String(req.body.actualTopic || "").trim();
    if (!types.includes(sessionType) || !Number.isSafeInteger(batchId) || batchId < 0 ||
        (batchId && sessionType !== "Lab") || experimentLabel.length > 150 ||
        plannedTopic.length > 4000 || actualTopic.length > 4000) {
      return res.status(400).json({ message: "Choose a valid class type and batch, and keep experiment/topic details within the allowed length." });
    }
    await ensureAttendanceRegisterSchema(db);
    let batch = { id: 0, name: sessionType === "Lab" ? "All students" : "", studentIds: [] };
    if (batchId) {
      await ensurePracticalBatchTables();
      batch = await resolveAttendanceBatch(db, allocation, semester, section, batchId);
      if (!batch) return res.status(400).json({ message: "Choose a practical batch belonging to this class." });
    }

    const eligibleStudents = await getRegisteredStudentsForSubject(
      db,
      allocation,
      semester,
      section,
      academicYear,
    );
    const eligibleUsns = new Set(
      eligibleStudents.map((student) => student.usn),
    );
    const attendance = submittedStudents.map((student) => ({
      usn: String(student.studentId || student.usn || "")
        .trim()
        .toUpperCase(),
      status: String(student.status || "")
        .trim()
        .toUpperCase(),
    }));
    const submittedUsns = new Set();
    const batchUsns = batch.id ? new Set(batch.studentIds) : null;
    for (const student of attendance) {
      if (
        !student.usn ||
        !eligibleUsns.has(student.usn) ||
        (batchUsns && !batchUsns.has(student.usn)) ||
        !["P", "A"].includes(student.status) ||
        submittedUsns.has(student.usn)
      ) {
        return res.status(400).json({
          message:
            "Attendance must contain unique USNs from the assigned class with a Present (P) or Absent (A) status.",
        });
      }
      submittedUsns.add(student.usn);
    }

    connection = await db.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;
    const sessionId = await saveAttendanceSession(connection, {
      facultyId, academicYear, semester, section, subjectCode, attendanceDate, period,
      hours: targetPeriods.length, sessionType, batch, experimentLabel, plannedTopic, actualTopic,
    });
    // If a saved lab is shortened, remove only its obsolete hour rows.
    await connection.query(`DELETE FROM faculty_attendance_records WHERE attendance_session_id = ? AND period NOT IN (${targetPeriods.map(() => "?").join(",")})`, [sessionId, ...targetPeriods]);
    const rowsToInsert = targetPeriods.flatMap((targetPeriod) =>
      attendance.map((student) => [
        facultyId,
        student.usn,
        academicYear,
        semester,
        section,
        subjectCode,
        String(req.body.subjectName || "").trim(),
        attendanceDate,
        targetPeriod,
        sessionType,
        student.status,
        sessionId,
      ]),
    );
    const placeholders = rowsToInsert
      .map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .join(", ");
    const values = rowsToInsert.flat();
    await connection.query(
      `INSERT INTO faculty_attendance_records
         (faculty_id, usn, academic_year, semester, section, subject_code,
          subject_name, attendance_date, period, session_type, status, attendance_session_id)
       VALUES ${placeholders}
       ON DUPLICATE KEY UPDATE
         faculty_id = VALUES(faculty_id),
         subject_name = VALUES(subject_name),
         session_type = VALUES(session_type),
         status = VALUES(status),
         attendance_session_id = VALUES(attendance_session_id),
         updated_at = CURRENT_TIMESTAMP`,
      values,
    );
    await connection.commit();
    transactionStarted = false;

    res.status(201).json({
      message: "Attendance saved successfully.",
      attendanceDate,
      period,
      studentCount: attendance.length,
    });
  } catch (err) {
    if (connection && transactionStarted) await connection.rollback();
    console.error("Error submitting faculty attendance:", err);
    res.status(500).json({
      message: "Failed to save attendance.",
      error: err.message,
    });
  } finally {
    if (connection) connection.release();
  }
};

exports.submitFacultyIaMarks = async (req, res) => {
  let connection;
  let transactionStarted = false;
  try {
    if (req.user?.role !== "faculty") {
      return res.status(403).json({ message: "Faculty access is required." });
    }

    await ensureFacultyAssessmentTables();
    const facultyId = String(req.user.username || "")
      .trim()
      .toUpperCase();
    const subjectCode = String(req.body.subjectCode || "")
      .trim()
      .toUpperCase();
    const academicYear = String(req.body.academicYear || "").trim();
    const semester = Number(req.body.semester);
    const section = String(req.body.section || "").trim();
    const source =
      req.body.source === "Excel Upload" ? "Excel Upload" : "Manual Entry";
    const fields = [
      ["ia1", "ia1", 25],
      ["ia2", "ia2", 25],
      ["task1", "task1", null],
      ["task2", "task2", null],
      ["external", "external", 50],
    ];
    const submittedMarks = Array.isArray(req.body.marks) ? req.body.marks : [];

    if (
      !facultyId ||
      !subjectCode ||
      !isValidAcademicYear(academicYear) ||
      !Number.isInteger(semester) ||
      semester < 1 ||
      semester > 8 ||
      !section ||
      submittedMarks.length === 0
    ) {
      return res.status(400).json({
        message:
          "Subject, academic year, semester, section, and student marks are required.",
      });
    }

    const allocation = await getFacultySubjectAllocation(
      db,
      facultyId,
      subjectCode,
      semester,
      section,
      academicYear,
    );
    if (!allocation) {
      return res
        .status(403)
        .json({ message: "This subject is not assigned to the faculty." });
    }

    const eligibleStudents = await getRegisteredStudentsForSubject(
      db,
      allocation,
      semester,
      section,
      academicYear,
    );
    const eligibleUsns = new Set(
      eligibleStudents.map((student) => student.usn),
    );
    const seenUsns = new Set();
    let hasAnyMark = false;
    const marks = [];

    for (const record of submittedMarks) {
      const usn = String(record.studentId || record.usn || "")
        .trim()
        .toUpperCase();
      if (!usn || !eligibleUsns.has(usn) || seenUsns.has(usn)) {
        return res.status(400).json({
          message: "Marks must contain unique USNs from the assigned class.",
        });
      }
      seenUsns.add(usn);

      const normalized = { usn };
      for (const [inputField, databaseField, maximum] of fields) {
        const rawValue = record[inputField];
        if (rawValue === "" || rawValue === null || rawValue === undefined) {
          normalized[databaseField] = null;
          continue;
        }
        const value = Number(rawValue);
        if (
          !Number.isFinite(value) ||
          value < 0 ||
          (maximum != null && value > maximum)
        ) {
          return res.status(400).json({
            message:
              maximum == null
                ? `${inputField} must be zero or greater.`
                : `${inputField} must be between 0 and ${maximum}.`,
          });
        }
        normalized[databaseField] = value;
        hasAnyMark = true;
      }
      marks.push(normalized);
    }

    if (!hasAnyMark) {
      return res.status(400).json({
        message: "Enter at least one IA mark before submitting.",
      });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;
    const snapshotUsns = marks
      .filter((record) => record.ia1 != null || record.ia2 != null)
      .map((record) => record.usn);
    const attendanceSnapshots = new Map();
    if (snapshotUsns.length > 0) {
      const [attendanceRows] = await connection.query(
        `SELECT UPPER(usn) AS usn,
                ROUND(100 * SUM(status = 'P') / NULLIF(COUNT(*), 0), 2) AS attendance_percentage
         FROM faculty_attendance_records
         WHERE academic_year = ? AND semester = ? AND section = ? AND subject_code = ?
           AND UPPER(usn) IN (?) AND attendance_date <= CURRENT_DATE()
         GROUP BY UPPER(usn)`,
        [academicYear, semester, section, subjectCode, snapshotUsns],
      );
      for (const row of attendanceRows) {
        attendanceSnapshots.set(row.usn, row.attendance_percentage);
      }
    }
    const rows = marks.map((record) => [
      facultyId,
      record.usn,
      academicYear,
      semester,
      section,
      subjectCode,
      String(req.body.subjectName || "").trim(),
      record.ia1,
      record.ia2,
      record.task1,
      record.task2,
      record.ia1 == null || record.ia2 == null
        ? null
        : (record.ia1 + record.ia2) / 2,
      record.external,
      record.ia1 == null ? null : (attendanceSnapshots.get(record.usn) ?? null),
      record.ia1 == null ? null : new Date(),
      record.ia2 == null ? null : (attendanceSnapshots.get(record.usn) ?? null),
      record.ia2 == null ? null : new Date(),
      source,
    ]);
    await connection.query(
      `INSERT INTO faculty_ia_marks
         (faculty_id, usn, academic_year, semester, section, subject_code,
          subject_name, ia1, ia2, task1, task2, final_ia, external,
          attendance_i, attendance_i_captured_at,
          attendance_ii, attendance_ii_captured_at, source)
       VALUES ?
       ON DUPLICATE KEY UPDATE
         faculty_id = VALUES(faculty_id),
         subject_name = VALUES(subject_name),
         ia1 = VALUES(ia1),
         ia2 = VALUES(ia2),
         task1 = VALUES(task1),
         task2 = VALUES(task2),
         final_ia = VALUES(final_ia),
         external = VALUES(external),
         attendance_i = IF(attendance_i_captured_at IS NULL, VALUES(attendance_i), attendance_i),
         attendance_i_captured_at = COALESCE(attendance_i_captured_at, VALUES(attendance_i_captured_at)),
         attendance_ii = IF(attendance_ii_captured_at IS NULL, VALUES(attendance_ii), attendance_ii),
         attendance_ii_captured_at = COALESCE(attendance_ii_captured_at, VALUES(attendance_ii_captured_at)),
         source = VALUES(source),
         submitted_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP`,
      [rows],
    );
    await connection.commit();
    transactionStarted = false;

    res.status(201).json({
      message: "IA marks saved successfully.",
      studentCount: marks.length,
    });
  } catch (err) {
    if (connection && transactionStarted) await connection.rollback();
    console.error("Error submitting faculty IA marks:", err);
    res.status(500).json({
      message: "Failed to save IA marks.",
      error: err.message,
    });
  } finally {
    if (connection) connection.release();
  }
};

exports.getHodStudentAssessmentReport = async (req, res) => {
  try {
    if (req.user?.role !== "hod") {
      return res.status(403).json({ message: "HOD access is required." });
    }

    const hodId = String(req.user.id || "")
      .trim()
      .toUpperCase();
    const [[hod]] = await db.query(
      `SELECT f.dept_code, d.dept_name
       FROM faculty f
       JOIN departments d ON d.dept_code = f.dept_code
       WHERE UPPER(f.faculty_id) = ? AND f.is_hod = TRUE
       LIMIT 1`,
      [hodId],
    );
    if (!hod) {
      return res.status(403).json({
        message: "The signed-in HOD department could not be verified.",
      });
    }

    const usn = String(req.params.usn || "")
      .trim()
      .toUpperCase();
    if (!usn || usn.length > 20) {
      return res
        .status(400)
        .json({ message: "A valid student USN is required." });
    }

    const branchValues = getStudentBranchValues(hod.dept_code, hod.dept_name);
    const [[student]] = await db.query(
      `SELECT sp.usn
       FROM student_profiles sp
       WHERE UPPER(TRIM(sp.usn)) = ?
         AND UPPER(TRIM(sp.branch)) IN (${branchValues.map(() => "?").join(", ")})
       LIMIT 1`,
      [usn, ...branchValues],
    );
    if (!student) {
      return res.status(404).json({
        message: "Student not found in your HOD department.",
      });
    }

    await ensureFacultyAssessmentTables();
    const facultyAssessments = await getFacultyAssessments(usn);
    const [records] = await db.query(
      `SELECT * FROM student_academic_records WHERE UPPER(usn) = ?
       ORDER BY semester ASC, subject_code ASC`,
      [usn],
    );
    const availableSemesters = [
      ...new Set([
        ...facultyAssessments.map((assessment) => Number(assessment.semester)),
        ...records.map((record) => Number(record.semester)),
      ]),
    ].sort((a, b) => a - b);

    res.set("Cache-Control", "no-store");
    return res.json({ usn, availableSemesters, facultyAssessments, records });
  } catch (err) {
    console.error("Error fetching HOD student assessment report:", err);
    return res.status(500).json({
      message: "Failed to fetch the student's attendance and IA report.",
      error: err.message,
    });
  }
};

// 9. Get Student Academic Grades & Attendance Ledger
exports.getStudentGrades = async (req, res) => {
  try {
    const usn = req.params.usn?.trim()?.toUpperCase();
    const semester = req.query.semester
      ? parseInt(req.query.semester, 10)
      : null;

    if (!usn) {
      return res.status(400).json({ message: "USN is required." });
    }
    if (
      req.user?.role !== "student" ||
      String(req.user.username || "")
        .trim()
        .toUpperCase() !== usn
    ) {
      return res.status(403).json({
        message: "Students can only view their own academic records.",
      });
    }

    // The legacy grade view may not exist yet in a fresh installation.
    let allRows = [];
    try {
      [allRows] = await db.query(
        `SELECT * FROM student_academic_records WHERE UPPER(usn) = ?
         ORDER BY semester ASC, subject_code ASC`,
        [usn],
      );
    } catch (error) {
      if (error.code !== "ER_NO_SUCH_TABLE") throw error;
    }
    const allFacultyAssessments = await getFacultyAssessments(usn, null, {
      allowMissingTables: true,
    });
    const availableSemesters = [
      ...new Set([
        ...allRows.map((record) => Number(record.semester)),
        ...allFacultyAssessments.map((record) => Number(record.semester)),
      ]),
    ].filter(Number.isFinite).sort((a, b) => a - b);
    const rows = semester
      ? allRows.filter((record) => Number(record.semester) === semester)
      : allRows;
    const facultyAssessments = semester
      ? allFacultyAssessments.filter(
          (record) => Number(record.semester) === semester,
        )
      : allFacultyAssessments;

    // Compute summary statistics if records exist
    let totalCredits = 0;
    let totalCreditPoints = 0;
    let attendanceSum = 0;

    rows.forEach((r) => {
      totalCredits += Number(r.credits) || 0;
      totalCreditPoints += Number(r.credit_point) || 0;
      attendanceSum += Number(r.final_attendance) || 0;
    });

    const sgpa =
      totalCredits > 0 ? (totalCreditPoints / totalCredits).toFixed(2) : "0.00";
    const avgAttendance =
      rows.length > 0 ? (attendanceSum / rows.length).toFixed(1) : "0.0";
    const facultyAttendanceRecords = facultyAssessments.filter(
      (record) => record.periodCount > 0,
    );
    const facultyAttendanceAverage =
      facultyAttendanceRecords.length > 0
        ? (
            facultyAttendanceRecords.reduce(
              (sum, record) => sum + record.attendancePercentage,
              0,
            ) / facultyAttendanceRecords.length
          ).toFixed(1)
        : avgAttendance;

    res.json({
      usn,
      availableSemesters,
      selectedSemester:
        semester ||
        (availableSemesters.length > 0 ? availableSemesters[0] : null),
      records: rows,
      facultyAssessments,
      summary: {
        totalCredits,
        totalCreditPoints,
        sgpa: parseFloat(sgpa),
        avgAttendance: parseFloat(facultyAttendanceAverage),
        totalSubjects: rows.length,
      },
    });
  } catch (err) {
    console.error("Error fetching student academic records:", err);
    res
      .status(500)
      .json({ message: "Failed to fetch student grades", error: err.message });
  }
};

const {
  uploadActivityCertificate,
  withCertificateUrl,
} = require("../services/activityCertificates");
const {
  RegistrationImageError,
  deleteRegistrationImages,
} = require("../services/registrationImages");

let activityToDateReady = false;

async function ensureStudentActivityToDateColumn() {
  if (activityToDateReady) return;
  const [cols] = await db.query(
    "SHOW COLUMNS FROM student_extracurricular_activities",
  );
  const existing = new Set((cols || []).map((c) => c.Field));
  if (!existing.has("to_date")) {
    await db.query(
      "ALTER TABLE student_extracurricular_activities ADD COLUMN to_date DATE NULL AFTER event_date",
    );
  }
  activityToDateReady = true;
}

// 10. Get Extracurricular Activities for a student + eligible semester range (Option B)
exports.getStudentActivities = async (req, res) => {
  try {
    const usn = req.params.usn?.trim()?.toUpperCase();
    if (!usn) {
      return res.status(400).json({ message: "USN is required." });
    }

    await ensureStudentActivityToDateColumn();

    // Use the actual profile semester; course enrollments can include future terms.
    const maxSem = await require('../services/studentActivitySemester').currentActivitySemester(db, usn);
    // Eligible semesters from 1 to maxSem
    const eligibleSemesters = [];
    for (let s = 1; s <= maxSem; s++) {
      eligibleSemesters.push(s);
    }

    // 2. Fetch existing activities for this student
    const [activities] = await db.query(
      `SELECT id, usn, semester, category, other_category_title, title,
              organizer, event_date, to_date, certificate_url, created_at
       FROM student_extracurricular_activities
       WHERE UPPER(usn) = ?
       ORDER BY semester DESC, created_at DESC`,
      [usn],
    );

    res.set("Cache-Control", "private, no-store");
    res.json({
      usn,
      maxSemester: maxSem,
      eligibleSemesters,
      activities: activities.map(withCertificateUrl),
    });
  } catch (err) {
    console.error("Error fetching extracurricular activities:", err);
    res.status(500).json({
      message: "Failed to fetch extracurricular activities",
      error: err.message,
    });
  }
};

// 11. Upload / Add a new Extracurricular Activity
exports.addStudentActivity = async (req, res) => {
  let uploadedPublicId;
  let saved = false;
  try {
    const usn = req.params.usn?.trim()?.toUpperCase();
    const {
      semester,
      category,
      otherCategoryTitle,
      title,
      organizer,
      eventDate,
      toDate,
      certificateUrl,
    } = req.body;

    if (!usn) {
      return res.status(400).json({ message: "USN is required." });
    }
    if (!semester || !category || !title || !certificateUrl) {
      return res.status(400).json({
        message:
          "Semester, category, activity title, and certificate proof are mandatory.",
      });
    }
    if (eventDate && toDate && String(toDate) < String(eventDate)) {
      return res.status(400).json({
        message: "To Date cannot be earlier than From Date.",
      });
    }

    await ensureStudentActivityToDateColumn();

    if (category === "Others" && !otherCategoryTitle?.trim()) {
      return res.status(400).json({
        message: 'Please specify the custom category name for "Others".',
      });
    }

    // Enforce the same current-profile semester limit before uploading proof.
    const maxAllowed = await require('../services/studentActivitySemester').currentActivitySemester(db, usn);
    if (
      !Number.isInteger(Number(semester)) ||
      Number(semester) < 1 ||
      Number(semester) > maxAllowed
    ) {
      return res.status(400).json({
        message: `Invalid semester: You can only upload achievements up to your current enrolled semester (${maxAllowed}).`,
      });
    }

    uploadedPublicId = await uploadActivityCertificate(certificateUrl);
    const [insertResult] = await db.query(
      `
      INSERT INTO student_extracurricular_activities (
        usn, semester, category, other_category_title,
        title, organizer, event_date, to_date, certificate_url
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        usn,
        parseInt(semester, 10),
        category,
        category === "Others" ? otherCategoryTitle.trim() : null,
        title.trim(),
        organizer ? organizer.trim() : null,
        eventDate || null,
        toDate || null,
        uploadedPublicId,
      ],
    );

    saved = true;
    const [[newRecord]] = await db.query(
      `SELECT id, usn, semester, category, other_category_title, title,
              organizer, event_date, to_date, certificate_url, created_at
       FROM student_extracurricular_activities
       WHERE id = ?`,
      [insertResult.insertId],
    );

    res.status(201).json({
      message: "Extracurricular achievement submitted successfully!",
      activity: withCertificateUrl(newRecord),
    });
  } catch (err) {
    console.error("Error adding extracurricular activity:", err);
    if (uploadedPublicId && !saved)
      await deleteRegistrationImages([uploadedPublicId]);
    if (err instanceof RegistrationImageError) {
      return res.status(err.status).json({ message: err.message });
    }
    res.status(500).json({
      message: "Failed to record extracurricular activity",
      error: err.message,
    });
  }
};

// Compatibility exports share the canonical approval workflow; legacy callers
// must never bypass HOD review state or approved-plan locking.
exports.getFacultyLessonPlan = (req, res) =>
  require("./facultyLessonPlanController").load(req, res);
exports.submitFacultyLessonPlan = (req, res) =>
  require("./facultyLessonPlanController").save(req, res);

let practicalBatchTablesPromise;
const ensurePracticalBatchTables = async (runner = db) => {
  if (typeof runner?.query !== "function") return;
  if (!practicalBatchTablesPromise) {
    practicalBatchTablesPromise = (async () => {
      await runner.query(`
        CREATE TABLE IF NOT EXISTS practical_batches (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          dept_code VARCHAR(10) NOT NULL,
          enrolled_year VARCHAR(10) NOT NULL,
          semester VARCHAR(30) NOT NULL DEFAULT '',
          section VARCHAR(30) NOT NULL DEFAULT '',
          batch_number INT UNSIGNED NOT NULL,
          batch_name VARCHAR(40) NOT NULL,
          created_by VARCHAR(30) NOT NULL DEFAULT '',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_practical_batch
            (dept_code, enrolled_year, semester, section, batch_number),
          INDEX idx_practical_batch_scope (dept_code, enrolled_year, semester, section)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await runner.query(`
        CREATE TABLE IF NOT EXISTS practical_batch_students (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          batch_id BIGINT UNSIGNED NOT NULL,
          dept_code VARCHAR(10) NOT NULL,
          enrolled_year VARCHAR(10) NOT NULL,
          semester VARCHAR(30) NOT NULL DEFAULT '',
          section VARCHAR(30) NOT NULL DEFAULT '',
          usn VARCHAR(20) NOT NULL,
          assigned_by VARCHAR(30) NOT NULL DEFAULT '',
          assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_practical_student_scope
            (dept_code, enrolled_year, semester, section, usn),
          INDEX idx_practical_student_batch (batch_id),
          FOREIGN KEY (batch_id) REFERENCES practical_batches(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    })().catch((error) => {
      practicalBatchTablesPromise = null;
      throw error;
    });
  }
  await practicalBatchTablesPromise;
};

const verifyHodAccount = async (req, res) => {
  if (req.user?.role !== "hod") {
    res.status(403).json({ message: "HOD access is required." });
    return null;
  }

  const hodId = String(req.user.id || req.user.username || "")
    .trim()
    .toUpperCase();
  const [[hod]] = await db.query(
    `SELECT f.dept_code, d.dept_name
     FROM faculty f
     JOIN departments d ON d.dept_code = f.dept_code
     WHERE UPPER(f.faculty_id) = ? AND f.is_hod = TRUE
     LIMIT 1`,
    [hodId],
  );
  if (!hod) {
    res
      .status(403)
      .json({ message: "The signed-in HOD department could not be verified." });
    return null;
  }
  return { ...hod, hodId };
};

const buildPracticalBatchPayload = async ({
  hod,
  enrolledYear,
  semester,
  section,
  usnSearch = "",
}) => {
  await ensurePracticalBatchTables();

  const [batchRows] = await db.query(
    `SELECT id, dept_code, enrolled_year, semester, section, batch_number, batch_name, created_at
     FROM practical_batches
     WHERE dept_code = ? AND enrolled_year = ? AND semester = ? AND section = ?
     ORDER BY batch_number ASC`,
    [hod.dept_code, enrolledYear, semester, section],
  );

  const [assignedRows] = await db.query(
    `SELECT pbs.batch_id, pbs.usn, pbs.assigned_at,
            sp.full_name, sp.branch, sp.current_semester, sp.section
     FROM practical_batch_students pbs
     JOIN student_profiles sp
       ON CONVERT(UPPER(sp.usn) USING utf8mb4) COLLATE utf8mb4_unicode_ci =
          CONVERT(UPPER(pbs.usn) USING utf8mb4) COLLATE utf8mb4_unicode_ci
     WHERE pbs.dept_code = ? AND pbs.enrolled_year = ? AND pbs.semester = ? AND pbs.section = ?
     ORDER BY pbs.usn ASC`,
    [hod.dept_code, enrolledYear, semester, section],
  );

  const assignedByBatch = new Map();
  const assignedUsnSet = new Set();
  assignedRows.forEach((row) => {
    const key = Number(row.batch_id);
    if (!assignedByBatch.has(key)) assignedByBatch.set(key, []);
    assignedByBatch.get(key).push({
      usn: row.usn,
      full_name: row.full_name,
      branch: row.branch,
      current_semester: row.current_semester,
      section: row.section,
      assigned_at: row.assigned_at,
    });
    assignedUsnSet.add(String(row.usn).trim().toUpperCase());
  });

  const batches = batchRows.map((batch) => {
    const students = assignedByBatch.get(Number(batch.id)) || [];
    return {
      id: Number(batch.id),
      batchNumber: Number(batch.batch_number),
      batchName: batch.batch_name,
      studentCount: students.length,
      assignedStudents: students,
    };
  });

  const branchValues = getStudentBranchValues(hod.dept_code, hod.dept_name);
  const branchFilter = `UPPER(TRIM(sp.branch)) IN (${branchValues.map(() => "?").join(", ")})`;
  const conditions = [`${branchFilter}`, "sp.enrolled_year = ?"];
  const params = [...branchValues, enrolledYear];
  if (semester) {
    conditions.push("sp.current_semester = ?");
    params.push(semester);
  }
  if (section) {
    conditions.push("sp.section = ?");
    params.push(section);
  }
  if (usnSearch) {
    conditions.push("UPPER(sp.usn) LIKE ?");
    params.push(`%${usnSearch}%`);
  }

  const [eligibleRows] = await db.query(
    `SELECT sp.usn, sp.full_name, sp.branch, sp.current_semester, sp.section
     FROM student_profiles sp
     WHERE ${conditions.join(" AND ")}
     ORDER BY sp.usn ASC`,
    params,
  );

  const unassignedStudents = eligibleRows.filter(
    (student) => !assignedUsnSet.has(String(student.usn).trim().toUpperCase()),
  );

  return {
    scope: { enrolledYear, semester, section },
    batches,
    totalUnassigned: unassignedStudents.length,
    unassignedStudents,
  };
};

exports.getHodPracticalBatches = async (req, res) => {
  try {
    const hod = await verifyHodAccount(req, res);
    if (!hod) return;

    const enrolledYear = String(req.query.enrolledYear || "").trim();
    const semester = String(req.query.semester || "").trim();
    const section = String(req.query.section || "").trim();
    const usnSearch = String(req.query.usn || "")
      .trim()
      .toUpperCase();

    if (!/^\d{4}$/.test(enrolledYear)) {
      return res
        .status(400)
        .json({ message: "Enrolled year must be a four-digit year." });
    }
    if (semester.length > 30 || section.length > 30 || usnSearch.length > 20) {
      return res
        .status(400)
        .json({ message: "A student list filter exceeds its allowed length." });
    }

    const payload = await buildPracticalBatchPayload({
      hod,
      enrolledYear,
      semester,
      section,
      usnSearch,
    });
    return res.json(payload);
  } catch (err) {
    console.error("Error fetching practical batches:", err);
    return res.status(500).json({
      message: "Failed to fetch practical batches.",
      error: err.message,
    });
  }
};

exports.createHodPracticalBatch = async (req, res) => {
  let connection;
  try {
    const hod = await verifyHodAccount(req, res);
    if (!hod) return;

    const enrolledYear = String(req.body.enrolledYear || "").trim();
    const semester = String(req.body.semester || "").trim();
    const section = String(req.body.section || "").trim();

    if (!/^\d{4}$/.test(enrolledYear)) {
      return res
        .status(400)
        .json({ message: "Enrolled year must be a four-digit year." });
    }
    if (semester.length > 30 || section.length > 30) {
      return res
        .status(400)
        .json({ message: "Semester or section exceeds its allowed length." });
    }

    connection = await db.getConnection();
    await ensurePracticalBatchTables(connection);
    await connection.beginTransaction();

    const [[maxRow]] = await connection.query(
      `SELECT COALESCE(MAX(batch_number), 0) AS maxNumber
       FROM practical_batches
       WHERE dept_code = ? AND enrolled_year = ? AND semester = ? AND section = ?
       FOR UPDATE`,
      [hod.dept_code, enrolledYear, semester, section],
    );

    const requestedNumber = Number(req.body.batchNumber);
    const nextNumber =
      Number.isInteger(requestedNumber) && requestedNumber >= 1
        ? requestedNumber
        : Math.max(Number(maxRow?.maxNumber || 0), 2) + 1;
    const batchName = `Batch ${nextNumber}`;

    const [insertResult] = await connection.query(
      `INSERT INTO practical_batches
         (dept_code, enrolled_year, semester, section, batch_number, batch_name, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        hod.dept_code,
        enrolledYear,
        semester,
        section,
        nextNumber,
        batchName,
        hod.hodId,
      ],
    );
    await connection.commit();
    connection.release();
    connection = null;

    const payload = await buildPracticalBatchPayload({
      hod,
      enrolledYear,
      semester,
      section,
    });

    return res.status(201).json({
      message: `${batchName} created successfully.`,
      createdBatchId: Number(insertResult.insertId),
      ...payload,
    });
  } catch (err) {
    if (connection) await connection.rollback();
    console.error("Error creating practical batch:", err);
    return res.status(500).json({
      message: "Failed to create practical batch.",
      error: err.message,
    });
  } finally {
    if (connection) connection.release();
  }
};

exports.assignStudentsToPracticalBatch = async (req, res) => {
  let connection;
  try {
    const hod = await verifyHodAccount(req, res);
    if (!hod) return;

    const batchIdParam = req.params.batchId;
    const batchId = Number(batchIdParam);
    const requestedBatchNumber = Number(req.body.batchNumber);
    const reqEnrolledYear = String(req.body.enrolledYear || "").trim();
    const reqSemester = String(req.body.semester || "").trim();
    const reqSection = String(req.body.section || "").trim();
    const rawUsns = Array.isArray(req.body.usns) ? req.body.usns : [];
    const usns = [
      ...new Set(
        rawUsns
          .map((value) =>
            String(value || "")
              .trim()
              .toUpperCase(),
          )
          .filter(Boolean),
      ),
    ];

    const isSlotAssignment =
      batchIdParam === "slot" &&
      Number.isInteger(requestedBatchNumber) &&
      requestedBatchNumber >= 1 &&
      /^\d{4}$/.test(reqEnrolledYear);

    if (
      (!isSlotAssignment && (!Number.isInteger(batchId) || batchId < 1)) ||
      usns.length === 0
    ) {
      return res.status(400).json({
        message: "Select a valid practical batch and at least one student.",
      });
    }

    await ensurePracticalBatchTables();
    let batch = null;
    if (isSlotAssignment) {
      const slotName = `Batch ${requestedBatchNumber}`;
      await db.query(
        `INSERT IGNORE INTO practical_batches
           (dept_code, enrolled_year, semester, section, batch_number, batch_name, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          hod.dept_code,
          reqEnrolledYear,
          reqSemester,
          reqSection,
          requestedBatchNumber,
          slotName,
          hod.hodId,
        ],
      );
      const [[foundSlot]] = await db.query(
        `SELECT id, dept_code, enrolled_year, semester, section, batch_number, batch_name
         FROM practical_batches
         WHERE dept_code = ? AND enrolled_year = ? AND semester = ? AND section = ? AND batch_number = ?
         LIMIT 1`,
        [
          hod.dept_code,
          reqEnrolledYear,
          reqSemester,
          reqSection,
          requestedBatchNumber,
        ],
      );
      batch = foundSlot || null;
    } else {
      const [[foundBatch]] = await db.query(
        `SELECT id, dept_code, enrolled_year, semester, section, batch_number, batch_name
         FROM practical_batches
         WHERE id = ? AND dept_code = ?`,
        [batchId, hod.dept_code],
      );
      batch = foundBatch || null;
    }

    if (!batch) {
      return res
        .status(404)
        .json({ message: "Practical batch not found for your department." });
    }

    const branchValues = getStudentBranchValues(hod.dept_code, hod.dept_name);
    const branchFilter = `UPPER(TRIM(sp.branch)) IN (${branchValues.map(() => "?").join(", ")})`;
    const studentConditions = [
      `${branchFilter}`,
      "sp.enrolled_year = ?",
      `UPPER(sp.usn) IN (${usns.map(() => "?").join(", ")})`,
    ];
    const studentParams = [...branchValues, batch.enrolled_year, ...usns];
    if (batch.semester) {
      studentConditions.push("sp.current_semester = ?");
      studentParams.push(batch.semester);
    }
    if (batch.section) {
      studentConditions.push("sp.section = ?");
      studentParams.push(batch.section);
    }

    const [eligibleRows] = await db.query(
      `SELECT UPPER(sp.usn) AS usn
       FROM student_profiles sp
       WHERE ${studentConditions.join(" AND ")}`,
      studentParams,
    );
    const eligibleSet = new Set(eligibleRows.map((row) => row.usn));
    if (eligibleSet.size !== usns.length) {
      return res.status(400).json({
        message:
          "One or more selected students do not belong to the active year, semester, and section.",
      });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [existingAssignments] = await connection.query(
      `SELECT pbs.usn, pb.batch_name
       FROM practical_batch_students pbs
       JOIN practical_batches pb ON pb.id = pbs.batch_id
       WHERE pbs.dept_code = ? AND pbs.enrolled_year = ? AND pbs.semester = ? AND pbs.section = ?
         AND UPPER(pbs.usn) IN (${usns.map(() => "?").join(", ")})`,
      [
        hod.dept_code,
        batch.enrolled_year,
        batch.semester,
        batch.section,
        ...usns,
      ],
    );

    if (existingAssignments.length > 0) {
      await connection.rollback();
      const first = existingAssignments[0];
      return res.status(409).json({
        message: `${first.usn} is already assigned to ${first.batch_name}.`,
      });
    }

    const placeholders = usns.map(() => "(?, ?, ?, ?, ?, ?, ?)").join(", ");
    const values = usns.flatMap((usn) => [
      batch.id,
      hod.dept_code,
      batch.enrolled_year,
      batch.semester,
      batch.section,
      usn,
      hod.hodId,
    ]);

    await connection.query(
      `INSERT INTO practical_batch_students
         (batch_id, dept_code, enrolled_year, semester, section, usn, assigned_by)
       VALUES ${placeholders}`,
      values,
    );
    await connection.commit();
    connection.release();
    connection = null;

    const payload = await buildPracticalBatchPayload({
      hod,
      enrolledYear: batch.enrolled_year,
      semester: batch.semester,
      section: batch.section,
    });

    return res.status(201).json({
      message: `Assigned ${usns.length} student${usns.length === 1 ? "" : "s"} to ${batch.batch_name}.`,
      assignedBatchId: Number(batch.id),
      ...payload,
    });
  } catch (err) {
    if (connection) await connection.rollback();
    console.error("Error assigning students to practical batch:", err);
    return res.status(500).json({
      message: "Failed to assign students to practical batch.",
      error: err.message,
    });
  } finally {
    if (connection) connection.release();
  }
};

exports.removeStudentFromPracticalBatch = async (req, res) => {
  try {
    const hod = await verifyHodAccount(req, res);
    if (!hod) return;

    const batchId = Number(req.params.batchId);
    const usn = String(req.params.usn || "")
      .trim()
      .toUpperCase();

    if (!Number.isInteger(batchId) || batchId < 1 || !usn) {
      return res
        .status(400)
        .json({ message: "Valid practical batch and USN are required." });
    }

    await ensurePracticalBatchTables();
    const [[batch]] = await db.query(
      `SELECT id, enrolled_year, semester, section, batch_name
       FROM practical_batches
       WHERE id = ? AND dept_code = ?`,
      [batchId, hod.dept_code],
    );
    if (!batch) {
      return res
        .status(404)
        .json({ message: "Practical batch not found for your department." });
    }

    const [deleteResult] = await db.query(
      `DELETE FROM practical_batch_students
       WHERE batch_id = ? AND UPPER(usn) = ? AND dept_code = ?`,
      [batchId, usn, hod.dept_code],
    );

    if (deleteResult.affectedRows === 0) {
      return res.status(404).json({
        message: `${usn} is not assigned to ${batch.batch_name}.`,
      });
    }

    const payload = await buildPracticalBatchPayload({
      hod,
      enrolledYear: batch.enrolled_year,
      semester: batch.semester,
      section: batch.section,
    });

    return res.json({
      message: `Removed ${usn} from ${batch.batch_name}.`,
      ...payload,
    });
  } catch (err) {
    console.error("Error removing student from practical batch:", err);
    return res.status(500).json({
      message: "Failed to remove student from practical batch.",
      error: err.message,
    });
  }
};

exports.deleteHodPracticalBatch = async (req, res) => {
  try {
    const hod = await verifyHodAccount(req, res);
    if (!hod) return;

    const batchId = Number(req.params.batchId);
    if (!Number.isInteger(batchId) || batchId < 1) {
      return res
        .status(400)
        .json({ message: "Valid practical batch ID is required." });
    }

    await ensurePracticalBatchTables();
    const [[batch]] = await db.query(
      `SELECT id, enrolled_year, semester, section, batch_name
       FROM practical_batches
       WHERE id = ? AND dept_code = ?`,
      [batchId, hod.dept_code],
    );
    if (!batch) {
      return res
        .status(404)
        .json({ message: "Practical batch not found for your department." });
    }

    await db.query(
      `DELETE FROM practical_batch_students WHERE batch_id = ? AND dept_code = ?`,
      [batchId, hod.dept_code],
    );
    await db.query(
      `DELETE FROM practical_batches WHERE id = ? AND dept_code = ?`,
      [batchId, hod.dept_code],
    );

    const payload = await buildPracticalBatchPayload({
      hod,
      enrolledYear: batch.enrolled_year,
      semester: batch.semester,
      section: batch.section,
    });

    return res.json({
      message: `${batch.batch_name} removed successfully.`,
      ...payload,
    });
  } catch (err) {
    console.error("Error removing practical batch:", err);
    return res.status(500).json({
      message: "Failed to remove practical batch.",
      error: err.message,
    });
  }
};

exports.getFacultyPracticalBatches = async (req, res) => {
  try {
    if (req.user?.role !== "faculty") {
      return res.status(403).json({ message: "Faculty access is required." });
    }

    const facultyId = String(req.user.username || "")
      .trim()
      .toUpperCase();
    const subjectCode = String(req.query.subject_code || "")
      .trim()
      .toUpperCase();
    const semester = Number.parseInt(req.query.semester, 10);
    const section = String(req.query.section || "").trim();
    const academicYear = String(req.query.academic_year || "").trim();

    if (
      !facultyId ||
      !subjectCode ||
      !Number.isInteger(semester) ||
      !section ||
      !isValidAcademicYear(academicYear)
    ) {
      return res.status(400).json({
        message: "Subject, semester, section, and academic year are required.",
      });
    }

    const allocation = await getFacultySubjectAllocation(
      db,
      facultyId,
      subjectCode,
      semester,
      section,
      academicYear,
    );
    if (!allocation) {
      return res
        .status(404)
        .json({ message: "This subject is not assigned to the faculty." });
    }

    await ensurePracticalBatchTables();

    const branchValues = getStudentBranchValues(
      allocation.dept_code,
      allocation.dept_name,
    );
    const branchPlaceholders = branchValues
      .map(() => "CONVERT(? USING utf8mb4) COLLATE utf8mb4_unicode_ci")
      .join(", ");

    const [classStudents] = await db.query(
      `SELECT UPPER(sp.usn) AS usn, TRIM(COALESCE(sp.enrolled_year, '')) AS enrolled_year
       FROM student_profiles sp
       WHERE CAST(
               REPLACE(LOWER(TRIM(sp.current_semester)), 'semester', '')
               AS UNSIGNED
             ) = ?
         AND sp.academic_year = ?
         AND UPPER(TRIM(sp.section)) = UPPER(TRIM(?))
         AND CONVERT(UPPER(TRIM(sp.branch)) USING utf8mb4) COLLATE utf8mb4_unicode_ci
           IN (${branchPlaceholders})`,
      [semester, academicYear, section, ...branchValues],
    );

    const registeredUsns = new Set(classStudents.map((row) => row.usn));
    const enrolledYears = [
      ...new Set(classStudents.map((row) => row.enrolled_year).filter(Boolean)),
    ];
    if (enrolledYears.length === 0) {
      const startYear = academicYear.slice(0, 4);
      if (/^\d{4}$/.test(startYear)) enrolledYears.push(startYear);
    }

    if (enrolledYears.length === 0) {
      return res.json({ batches: [] });
    }

    const yearPlaceholders = enrolledYears.map(() => "?").join(", ");
    const [batchRows] = await db.query(
      `SELECT id, enrolled_year, semester, section, batch_number, batch_name
       FROM practical_batches
       WHERE dept_code = ?
         AND enrolled_year IN (${yearPlaceholders})
         AND (
           TRIM(semester) = ''
           OR CAST(REPLACE(LOWER(TRIM(semester)), 'semester', '') AS UNSIGNED) = ?
         )
         AND (
           TRIM(section) = ''
           OR UPPER(TRIM(section)) = UPPER(TRIM(?))
         )
       ORDER BY batch_number ASC`,
      [allocation.dept_code, ...enrolledYears, semester, section],
    );

    if (batchRows.length === 0) {
      return res.json({ batches: [] });
    }

    const batchIds = batchRows.map((row) => Number(row.id));
    const idPlaceholders = batchIds.map(() => "?").join(", ");
    const [studentRows] = await db.query(
      `SELECT batch_id, UPPER(usn) AS usn
       FROM practical_batch_students
       WHERE batch_id IN (${idPlaceholders})
       ORDER BY usn ASC`,
      batchIds,
    );

    const studentsByBatchId = new Map();
    studentRows.forEach((row) => {
      const key = Number(row.batch_id);
      if (registeredUsns.size > 0 && !registeredUsns.has(row.usn)) return;
      if (!studentsByBatchId.has(key)) studentsByBatchId.set(key, []);
      studentsByBatchId.get(key).push(row.usn);
    });

    const scopeMap = new Map();
    batchRows.forEach((row) => {
      const scopeKey = `${String(row.enrolled_year || "").trim()}|${String(row.semester || "").trim()}|${String(
        row.section || "",
      )
        .trim()
        .toUpperCase()}`;
      if (!scopeMap.has(scopeKey)) {
        scopeMap.set(scopeKey, {
          isExact:
            String(row.semester || "").trim() !== "" &&
            String(row.section || "").trim() !== "",
          assignedTotal: 0,
          rows: [],
        });
      }
      const bucket = scopeMap.get(scopeKey);
      const count = (studentsByBatchId.get(Number(row.id)) || []).length;
      bucket.assignedTotal += count;
      bucket.rows.push(row);
    });

    const scopes = Array.from(scopeMap.values());
    const exactPopulatedScopes = scopes.filter(
      (scope) => scope.isExact && scope.assignedTotal > 0,
    );
    const anyPopulatedScopes = scopes.filter(
      (scope) => scope.assignedTotal > 0,
    );
    const exactScopes = scopes.filter((scope) => scope.isExact);

    let chosenScopes = [];
    if (exactPopulatedScopes.length > 0) {
      chosenScopes = exactPopulatedScopes;
    } else if (anyPopulatedScopes.length > 0) {
      chosenScopes = anyPopulatedScopes;
    } else if (exactScopes.length > 0) {
      chosenScopes = [exactScopes[0]];
    } else if (scopes.length > 0) {
      chosenScopes = [scopes[0]];
    }

    const mergedByBatchNumber = new Map();
    chosenScopes
      .flatMap((scope) => scope.rows)
      .forEach((row) => {
        const batchNumber = Number(row.batch_number);
        const rowStudentIds = studentsByBatchId.get(Number(row.id)) || [];
        if (!mergedByBatchNumber.has(batchNumber)) {
          mergedByBatchNumber.set(batchNumber, {
            id: Number(row.id),
            batchNumber,
            batchName: row.batch_name,
            studentIds: [...rowStudentIds],
          });
        } else {
          const existing = mergedByBatchNumber.get(batchNumber);
          const mergedSet = new Set([...existing.studentIds, ...rowStudentIds]);
          existing.studentIds = [...mergedSet].sort();
        }
      });

    const batches = Array.from(mergedByBatchNumber.values())
      .sort((a, b) => a.batchNumber - b.batchNumber)
      .map((batch) => ({
        ...batch,
        studentCount: batch.studentIds.length,
      }));

    return res.json({ batches });
  } catch (err) {
    console.error("Error fetching faculty practical batches:", err);
    return res.status(500).json({
      message: "Failed to fetch practical batches.",
      error: err.message,
    });
  }
};

// 13. HOD Faculty Dossier (Full profile + achievements overview scoped to HOD department)
exports.getHodFacultyDossier = async (req, res) => {
  try {
    if (req.user?.role !== "hod") {
      return res.status(403).json({ message: "HOD access is required." });
    }

    const hodId = String(req.user.username || req.user.id || "")
      .trim()
      .toUpperCase();
    const [[hod]] = await db.query(
      `SELECT f.dept_code, d.dept_name
       FROM faculty f
       JOIN departments d ON d.dept_code = f.dept_code
       WHERE UPPER(f.faculty_id) = ? AND f.is_hod = TRUE
       LIMIT 1`,
      [hodId],
    );
    if (!hod) {
      return res.status(403).json({
        message: "The signed-in HOD department could not be verified.",
      });
    }

    const facultyId = String(req.params.facultyId || "")
      .trim()
      .toUpperCase();
    if (!facultyId) {
      return res.status(400).json({ message: "Faculty ID is required." });
    }

    const departmentFilter = getFacultyDepartmentFilter(hod.dept_code);
    const [rows] = await db.query(
      `SELECT fp.faculty_id, fp.title, fp.full_name, fp.department, fp.designation,
              fp.registration_data, fp.profile_photo_public_id, fp.signature_public_id,
              u.email AS user_email
       FROM faculty_profiles fp
       JOIN users u ON u.id = fp.user_id AND u.role = 'faculty'
       JOIN departments d ON d.dept_code = ?
       WHERE UPPER(fp.faculty_id) = ? AND ${departmentFilter.sql}
       LIMIT 1`,
      [hod.dept_code, facultyId, ...departmentFilter.values],
    );
    if (!rows.length) {
      return res.status(404).json({
        message: "Faculty member not found in your department.",
      });
    }

    const row = rows[0];
    const rawRegistration =
      typeof row.registration_data === "string"
        ? JSON.parse(row.registration_data)
        : row.registration_data || {};

    const { calculateExperience } = require("../services/facultyExperience");
    const { visibleFacultyProfile } = require("../services/facultyRegistration");
    const { getProfilePhotoUrl } = require("../services/registrationImages");
    const {
      fetchFacultyAchievementsByFacultyId,
    } = require("./facultyAchievementsController");

    const visibleProfile = visibleFacultyProfile(
      calculateExperience(rawRegistration),
    );
    const profile = {
      ...visibleProfile,
      facultyId: row.faculty_id,
      title: row.title || visibleProfile.title || "",
      fullName: row.full_name || visibleProfile.fullName || "",
      name: `${row.title || visibleProfile.title || ""} ${row.full_name || visibleProfile.fullName || ""}`.trim(),
      department: row.department || visibleProfile.department || hod.dept_name,
      designation: row.designation || visibleProfile.designation || "",
      email: visibleProfile.email || row.user_email || "",
      isHod: UPPER_HOD_MATCH(row.designation || visibleProfile.designation),
      profilePhotoUrl: getProfilePhotoUrl(row.profile_photo_public_id),
      signatureUrl: getProfilePhotoUrl(row.signature_public_id),
    };

    const achievementsData = await fetchFacultyAchievementsByFacultyId(facultyId);
    const counts = {
      publications: achievementsData.publications.length,
      patents: achievementsData.patents.length,
      funding: achievementsData.funding.length,
      research: achievementsData.research.length,
      awards: achievementsData.awards.length,
      workshops: achievementsData.workshops.length,
      fdp: achievementsData.fdp.length,
      universityResponsibilities: achievementsData.universityResponsibilities.length,
    };
    const totalCount = Object.values(counts).reduce((sum, n) => sum + n, 0);

    res.set("Cache-Control", "private, no-store");
    return res.json({
      success: true,
      facultyId,
      profile,
      achievements: {
        ...achievementsData,
        counts,
        totalCount,
      },
    });
  } catch (err) {
    console.error("Error fetching HOD faculty dossier:", err);
    return res.status(500).json({
      message: "Failed to load faculty profile and achievements.",
    });
  }
};

function UPPER_HOD_MATCH(designation) {
  return String(designation || "").toUpperCase().includes("HOD");
}
