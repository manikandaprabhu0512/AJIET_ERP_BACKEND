const schemaPromises = new WeakMap();
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const usnOf = (value) => String(value || "").trim().toUpperCase();
const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

function subjectSessionTypes(category, name = "") {
  const cat = String(category || "").trim().toUpperCase();
  const title = String(name || "").toUpperCase();
  if (cat === "LAB") return ["Lab"];
  if (cat === "IPCC" || cat.includes("INTEGRATED") ||
      (cat.includes("THEORY") && cat.includes("LAB")) ||
      (title.includes("THEORY") && title.includes("LAB"))) return ["Theory", "Lab"];
  return ["Theory"];
}

async function ensureAttendanceRegisterSchema(db) {
  if (!schemaPromises.has(db)) schemaPromises.set(db, (async () => {
    await db.query(`CREATE TABLE IF NOT EXISTS faculty_attendance_sessions (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      faculty_id VARCHAR(50) NOT NULL, academic_year VARCHAR(20) NOT NULL,
      semester TINYINT UNSIGNED NOT NULL, section VARCHAR(30) NOT NULL,
      subject_code VARCHAR(30) NOT NULL, attendance_date DATE NOT NULL,
      start_period TINYINT UNSIGNED NOT NULL, hours TINYINT UNSIGNED NOT NULL,
      session_type VARCHAR(20) NOT NULL, batch_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
      batch_name VARCHAR(100) NOT NULL DEFAULT '', experiment_label VARCHAR(150) NOT NULL DEFAULT '',
      planned_topic TEXT, actual_topic TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_attendance_register_session
        (faculty_id, academic_year, semester, section, subject_code, attendance_date, start_period, session_type, batch_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    const [columns] = await db.query("SHOW COLUMNS FROM faculty_attendance_records LIKE 'attendance_session_id'");
    if (!columns.length) {
      try {
        await db.query("ALTER TABLE faculty_attendance_records ADD COLUMN attendance_session_id BIGINT UNSIGNED NULL, ADD INDEX idx_attendance_session (attendance_session_id)");
      } catch (error) { if (error.code !== "ER_DUP_FIELDNAME") throw error; }
    }
  })().catch((error) => { schemaPromises.delete(db); throw error; }));
  await schemaPromises.get(db);
}

// Batch identity is validated against the allocated class. Membership is read
// across matching batch-number scopes because the existing picker merges them.
async function resolveAttendanceBatch(db, allocation, semester, section, batchId) {
  if (!batchId) return { id: 0, name: "", studentIds: [] };
  const [[batch]] = await db.query(
    "SELECT id, batch_number, batch_name, semester, section FROM practical_batches WHERE id = ? AND dept_code = ?",
    [batchId, allocation.dept_code],
  );
  if (!batch || (String(batch.semester || "").trim() && Number(String(batch.semester).replace(/semester/i, "").trim()) !== semester) ||
      (String(batch.section || "").trim() && String(batch.section).trim().toUpperCase() !== section.toUpperCase())) return null;
  const [members] = await db.query(`SELECT DISTINCT UPPER(pbs.usn) AS usn
    FROM practical_batch_students pbs JOIN practical_batches pb ON pb.id = pbs.batch_id
    WHERE pb.dept_code = ? AND pb.batch_number = ?
      AND (TRIM(pb.semester) = '' OR CAST(REPLACE(LOWER(TRIM(pb.semester)), 'semester', '') AS UNSIGNED) = ?)
      AND (TRIM(pb.section) = '' OR UPPER(TRIM(pb.section)) = UPPER(?))`,
  [allocation.dept_code, batch.batch_number, semester, section]);
  return { id: Number(batch.id), name: batch.batch_name, studentIds: members.map((row) => usnOf(row.usn)) };
}

async function saveAttendanceSession(connection, input) {
  const [result] = await connection.query(`INSERT INTO faculty_attendance_sessions
    (faculty_id, academic_year, semester, section, subject_code, attendance_date, start_period,
     hours, session_type, batch_id, batch_name, experiment_label, planned_topic, actual_topic)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), hours = VALUES(hours),
      batch_name = VALUES(batch_name), experiment_label = VALUES(experiment_label),
      planned_topic = VALUES(planned_topic), actual_topic = VALUES(actual_topic), updated_at = CURRENT_TIMESTAMP`,
  [input.facultyId, input.academicYear, input.semester, input.section, input.subjectCode,
    input.attendanceDate, input.period, input.hours, input.sessionType, input.batch.id,
    input.batch.name, input.experimentLabel, input.plannedTopic, input.actualTopic]);
  return Number(result.insertId);
}

function buildAttendanceRegister({ students, records, sessionType, allowedTypes, batchId = 0, batchMembers = [] }) {
  const sessions = new Map(), names = new Map(students.map((s) => [usnOf(s.usn), s.student_name]));
  const marks = new Map(), batches = new Map();
  let unclassified = 0, legacyLabHours = 0;
  for (const row of records) {
    const explicit = String(row.session_type || "").trim();
    const type = explicit || (allowedTypes.length === 1 ? allowedTypes[0] : "");
    if (!type) { unclassified++; continue; }
    if (Number(row.batch_id)) batches.set(Number(row.batch_id), { id: Number(row.batch_id), batchName: row.batch_name || `Batch ${row.batch_id}` });
    if (type !== sessionType || !["P", "A"].includes(row.status)) continue;
    if (sessionType === "Lab" && !row.attendance_session_id) legacyLabHours++;
    // A historical record without batch metadata cannot safely be attributed
    // to a student's current batch, which may have changed since that class.
    if (batchId && Number(row.batch_id) !== batchId) continue;
    const id = sessionType === "Theory" ? `${row.attendance_date}|${row.period}` :
      row.attendance_session_id ? `lab-${row.attendance_session_id}` : `legacy-${row.attendance_date}|${row.period}`;
    if (!sessions.has(id)) sessions.set(id, {
      id, date: row.attendance_date, startPeriod: Number(row.start_period || row.period),
      hours: sessionType === "Lab" ? Number(row.hours || 1) : 1,
      batchId: Number(row.batch_id || 0), batchName: row.batch_name || "",
      experimentLabel: row.experiment_label || "", plannedTopic: row.planned_topic || "",
      actualTopic: row.actual_topic || "", legacy: sessionType === "Lab" && !row.attendance_session_id,
    });
    const usn = usnOf(row.usn);
    names.set(usn, row.student_name || names.get(usn) || usn);
    if (!marks.has(usn)) marks.set(usn, new Map());
    if (!marks.get(usn).has(id)) marks.get(usn).set(id, new Map());
    marks.get(usn).get(id).set(Number(row.period), row.status);
  }
  const columns = [...sessions.values()].sort((a, b) => a.date.localeCompare(b.date) || a.startPeriod - b.startPeriod || a.batchName.localeCompare(b.batchName) || a.id.localeCompare(b.id));
  const roster = batchId ? new Set([...batchMembers.map(usnOf), ...marks.keys()]) : new Set([...names.keys(), ...marks.keys()]);
  const rows = [...roster].filter((usn) => names.has(usn)).sort().map((usn) => {
    let attendedHours = 0, recordedHours = 0;
    const cells = columns.map((session) => {
      const statuses = [...(marks.get(usn)?.get(session.id)?.values() || [])];
      if (!statuses.length) return null;
      const present = statuses.filter((status) => status === "P").length;
      attendedHours += present; recordedHours += statuses.length;
      return { present, absent: statuses.length - present, recorded: statuses.length,
        incomplete: statuses.length < session.hours,
        status: present === statuses.length ? "P" : present === 0 ? "A" : "Mixed" };
    });
    return { usn, studentName: names.get(usn) || usn, cells, attendedHours, recordedHours,
      attendancePercent: recordedHours ? Math.round(attendedHours * 10000 / recordedHours) / 100 : null };
  });
  const warnings = [];
  if (unclassified) warnings.push(`${unclassified} older attendance records have no Theory/Lab label and are excluded from both registers for this integrated subject.`);
  if (legacyLabHours) warnings.push(batchId
    ? "Older lab records without batch information are excluded here. Choose All batches to view them."
    : "Older lab records have no session grouping or batch information. Each saved period is shown as a separate 1-hour column; experiment details are not inferred.");
  return { sessions: columns, students: rows, batches: [...batches.values()], warnings };
}

function createAttendanceRegisterService({ db, ensureTables, ensureBatchTables, getAllocation, getStudents }) {
  return { async load(user, query) {
    if (user?.role !== "faculty") throw fail("Faculty access is required.", 403);
    const facultyId = usnOf(user.username), subjectCode = usnOf(query.subject_code);
    const semester = Number(query.semester), section = String(query.section || "").trim();
    const academicYear = String(query.academic_year || "").trim(), sessionType = query.session_type;
    const fromDate = String(query.from_date || ""), toDate = String(query.to_date || "");
    const batchId = query.batch_id ? Number(query.batch_id) : 0;
    const year = /^(\d{4})-(\d{2})$/.exec(academicYear);
    if (!facultyId || !subjectCode || subjectCode.length > 30 || !Number.isInteger(semester) || semester < 1 || semester > 8 ||
        !section || section.length > 30 || !year || (Number(year[1]) + 1) % 100 !== Number(year[2]) ||
        !["Theory", "Lab"].includes(sessionType) || (fromDate && !validDate(fromDate)) || (toDate && !validDate(toDate)) ||
        (fromDate && toDate && fromDate > toDate) || !Number.isSafeInteger(batchId) || batchId < 0 ||
        (batchId && sessionType !== "Lab")) throw fail("Choose valid subject, register, date range and batch filters.");
    await ensureTables();
    const allocation = await getAllocation(db, facultyId, subjectCode, semester, section, academicYear);
    if (!allocation) throw fail("This subject is not assigned to the faculty.", 404);
    const allowedTypes = subjectSessionTypes(allocation.subject_category, allocation.subject_name);
    if (!allowedTypes.includes(sessionType)) throw fail(`This subject has no ${sessionType.toLowerCase()} register.`);
    await ensureAttendanceRegisterSchema(db);
    const students = await getStudents(db, allocation, semester, section, academicYear);
    const params = [academicYear, semester, section, subjectCode];
    let dates = "";
    if (fromDate) { dates += " AND a.attendance_date >= ?"; params.push(fromDate); }
    if (toDate) { dates += " AND a.attendance_date <= ?"; params.push(toDate); }
    const [records] = await db.query(`SELECT DATE_FORMAT(a.attendance_date, '%Y-%m-%d') AS attendance_date,
      a.period, UPPER(a.usn) AS usn, sp.full_name AS student_name, a.status, a.session_type, a.attendance_session_id,
      s.start_period, s.hours, s.batch_id, s.batch_name, s.experiment_label, s.planned_topic, s.actual_topic
      FROM faculty_attendance_records a LEFT JOIN faculty_attendance_sessions s ON s.id = a.attendance_session_id
      LEFT JOIN student_profiles sp
        ON CONVERT(UPPER(sp.usn) USING utf8mb4) COLLATE utf8mb4_unicode_ci
         = CONVERT(UPPER(a.usn) USING utf8mb4) COLLATE utf8mb4_unicode_ci
      WHERE a.academic_year = ? AND a.semester = ? AND a.section = ? AND a.subject_code = ?${dates}
      ORDER BY a.attendance_date, a.period, a.usn`, params);
    let batch = null;
    if (batchId) {
      await ensureBatchTables();
      batch = await resolveAttendanceBatch(db, allocation, semester, section, batchId);
      let historical = records.find((r) => Number(r.batch_id) === batchId);
      if (!batch && !historical) {
        const [[snapshot]] = await db.query(`SELECT batch_name FROM faculty_attendance_sessions
          WHERE batch_id = ? AND academic_year = ? AND semester = ? AND section = ? AND subject_code = ? LIMIT 1`,
        [batchId, academicYear, semester, section, subjectCode]);
        historical = snapshot;
      }
      if (!batch && !historical) throw fail("Choose a practical batch belonging to this class.");
      if (!batch) batch = { id: batchId, name: historical.batch_name, studentIds: [] };
    }
    return { facultyId, subjectCode, subjectName: allocation.subject_name, semester, section, academicYear,
      sessionType, fromDate, toDate, batchId, batchName: batch?.name || "",
      ...buildAttendanceRegister({ students, records, sessionType, allowedTypes, batchId, batchMembers: batch?.studentIds || [] }) };
  } };
}

module.exports = { ensureAttendanceRegisterSchema, resolveAttendanceBatch, saveAttendanceSession,
  buildAttendanceRegister, createAttendanceRegisterService, subjectSessionTypes };
