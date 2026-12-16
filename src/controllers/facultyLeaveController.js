const db = require('../config/db');
const {
  facultyDepartmentAliases,
  getFacultyDepartmentFilter,
} = require('../services/departmentScope');

const ALLOWED_REVIEW_STATUSES = new Set(['Approved', 'Rejected']);
const TOTAL_ANNUAL_LEAVES = 15;
const TRACKED_LEAVE_TYPES = [
  'Casual Leave',
  'Medical Leave',
  'Special Casual Leave',
  'Restricted Holidays',
  'Earned Leave',
  'On Duty Leave',
];

function roundLeaveDays(value) {
  return Math.round(Number(value || 0) * 10) / 10;
}

function computeLeaveSummary(rows = [], totalLeaves = TOTAL_ANNUAL_LEAVES) {
  let leavesTaken = 0;
  let pendingDays = 0;
  let approvedCount = 0;
  let pendingCount = 0;
  const byType = Object.fromEntries(
    TRACKED_LEAVE_TYPES.map((type) => [type, { taken: 0, pending: 0 }]),
  );

  for (const row of rows) {
    const status = String(row.status || 'Pending').trim();
    const leaveType = String(row.leave_type ?? row.leaveType ?? '').trim();
    const days = Number(row.number_of_days ?? row.numberOfDays ?? 0);
    if (!Number.isFinite(days) || days <= 0) continue;

    if (leaveType && !byType[leaveType]) {
      byType[leaveType] = { taken: 0, pending: 0 };
    }

    if (status === 'Approved') {
      leavesTaken += days;
      approvedCount += 1;
      if (leaveType) byType[leaveType].taken = roundLeaveDays(byType[leaveType].taken + days);
    } else if (status === 'Pending') {
      pendingDays += days;
      pendingCount += 1;
      if (leaveType) byType[leaveType].pending = roundLeaveDays(byType[leaveType].pending + days);
    }
  }

  const roundedTaken = roundLeaveDays(leavesTaken);
  const roundedPending = roundLeaveDays(pendingDays);
  const remainingLeaves = roundLeaveDays(Math.max(0, totalLeaves - roundedTaken));

  return {
    totalLeaves,
    leavesTaken: roundedTaken,
    remainingLeaves,
    approvedCount,
    pendingCount,
    pendingDays: roundedPending,
    byType,
  };
}

let leaveTablePromise;
function ensureFacultyLeaveTable() {
  if (!leaveTablePromise) {
    leaveTablePromise = db
      .query(`
        CREATE TABLE IF NOT EXISTS faculty_leave_requests (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          faculty_id VARCHAR(50) NOT NULL,
          faculty_name VARCHAR(200) NOT NULL DEFAULT '',
          dept_code VARCHAR(30) NOT NULL DEFAULT '',
          department VARCHAR(200) NOT NULL DEFAULT '',
          leave_type VARCHAR(80) NOT NULL,
          from_date DATE NOT NULL,
          to_date DATE NOT NULL,
          number_of_days DECIMAL(4,1) NOT NULL DEFAULT 1.0,
          reason TEXT NOT NULL,
          alternate_arrangement VARCHAR(255) NOT NULL DEFAULT '',
          status VARCHAR(20) NOT NULL DEFAULT 'Pending',
          reviewed_by VARCHAR(50) NOT NULL DEFAULT '',
          reviewed_at DATETIME DEFAULT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_flr_faculty (faculty_id, created_at),
          INDEX idx_flr_dept_status (dept_code, status, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `)
      .catch((error) => {
        leaveTablePromise = null;
        throw error;
      });
  }
  return leaveTablePromise;
}

function formatSqlDate(val) {
  if (!val) return '';
  if (typeof val === 'string') return val.slice(0, 10);
  if (val instanceof Date && Number.isFinite(val.getTime())) {
    const year = val.getFullYear();
    const month = String(val.getMonth() + 1).padStart(2, '0');
    const day = String(val.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return String(val).slice(0, 10);
}

function isValidIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function formatLeaveRow(row) {
  return {
    id: row.id,
    facultyId: row.faculty_id,
    facultyName: row.faculty_name || row.faculty_id,
    deptCode: row.dept_code || '',
    department: row.department || '',
    leaveType: row.leave_type,
    fromDate: formatSqlDate(row.from_date),
    toDate: formatSqlDate(row.to_date),
    numberOfDays: Number(row.number_of_days),
    reason: row.reason || '',
    alternateArrangement: row.alternate_arrangement || '',
    status: row.status || 'Pending',
    reviewedBy: row.reviewed_by || '',
    reviewedAt: row.reviewed_at || null,
    appliedAt: row.created_at || null,
  };
}

function resolveDeptCodeFromName(departmentName, departments) {
  const target = String(departmentName || '').trim().toUpperCase();
  if (!target) return '';

  const exactDept = departments.find(
    (d) =>
      String(d.dept_name || '').trim().toUpperCase() === target ||
      String(d.dept_code || '').trim().toUpperCase() === target,
  );
  if (exactDept) return String(exactDept.dept_code || '').trim().toUpperCase();

  for (const [code, aliases] of Object.entries(facultyDepartmentAliases)) {
    if (aliases.some((alias) => alias.trim().toUpperCase() === target)) {
      return code;
    }
  }
  return '';
}

async function resolveFacultyDetails(facultyId) {
  const [[profileRow]] = await db.query(
    `SELECT fp.faculty_id,
            CONCAT_WS(' ', NULLIF(fp.title, ''), fp.full_name) AS full_name,
            fp.department
     FROM faculty_profiles fp
     WHERE UPPER(fp.faculty_id) = ?
     LIMIT 1`,
    [facultyId],
  );

  const [[facultyRow]] = await db.query(
    `SELECT f.faculty_id, f.name, f.dept_code, d.dept_name
     FROM faculty f
     LEFT JOIN departments d ON d.dept_code = f.dept_code
     WHERE UPPER(f.faculty_id) = ?
     LIMIT 1`,
    [facultyId],
  );

  const [departments] = await db.query(
    'SELECT dept_code, dept_name FROM departments',
  );

  const facultyName = String(
    profileRow?.full_name || facultyRow?.name || facultyId,
  ).trim();
  const department = String(
    profileRow?.department || facultyRow?.dept_name || '',
  ).trim();
  const deptCode = String(
    facultyRow?.dept_code ||
      resolveDeptCodeFromName(department, departments) ||
      '',
  )
    .trim()
    .toUpperCase();

  return { facultyName, department, deptCode };
}

async function resolveHodDepartment(req, res) {
  if (req.user?.role !== 'hod') {
    res.status(403).json({ message: 'HOD access is required.' });
    return null;
  }
  const hodId = String(req.user.username || req.user.id || '')
    .trim()
    .toUpperCase();
  const [[hod]] = await db.query(
    `SELECT f.faculty_id, f.dept_code, d.dept_name
     FROM faculty f
     JOIN departments d ON d.dept_code = f.dept_code
     WHERE UPPER(f.faculty_id) = ? AND f.is_hod = TRUE
     LIMIT 1`,
    [hodId],
  );
  if (!hod) {
    res.status(403).json({
      message: 'The signed-in HOD department could not be verified.',
    });
    return null;
  }
  const aliases = facultyDepartmentAliases[hod.dept_code] || [];
  const allowedDepartmentNames = [
    hod.dept_name,
    ...aliases,
  ]
    .map((name) => String(name || '').trim().toUpperCase())
    .filter(Boolean);

  return {
    hodId,
    deptCode: String(hod.dept_code || '').trim().toUpperCase(),
    deptName: hod.dept_name,
    allowedDepartmentNames,
  };
}

exports.listFacultyLeaves = async (req, res) => {
  try {
    await ensureFacultyLeaveTable();
    if (req.user?.role !== 'faculty') {
      return res.status(403).json({ message: 'Faculty access is required.' });
    }
    const facultyId = String(req.user?.username || req.user?.id || '')
      .trim()
      .toUpperCase();
    if (!facultyId) {
      return res.status(400).json({ message: 'Faculty ID is unavailable.' });
    }

    const [rows] = await db.query(
      `SELECT id, faculty_id, faculty_name, dept_code, department,
              leave_type, from_date, to_date, number_of_days,
              reason, alternate_arrangement, status, reviewed_by, reviewed_at, created_at
       FROM faculty_leave_requests
       WHERE UPPER(faculty_id) = ?
       ORDER BY created_at DESC, id DESC`,
      [facultyId],
    );

    res.set('Cache-Control', 'no-store');
    return res.json({
      success: true,
      leaveRequests: rows.map(formatLeaveRow),
      leaveSummary: computeLeaveSummary(rows),
    });
  } catch (error) {
    console.error('Error loading faculty leave requests:', error);
    return res.status(500).json({ message: 'Failed to load leave requests.' });
  }
};

exports.listDepartmentColleagues = async (req, res) => {
  try {
    if (req.user?.role !== 'faculty') {
      return res.status(403).json({ message: 'Faculty access is required.' });
    }
    const facultyId = String(req.user?.username || req.user?.id || '')
      .trim()
      .toUpperCase();
    if (!facultyId) {
      return res.status(400).json({ message: 'Faculty ID is unavailable.' });
    }

    const { department, deptCode } = await resolveFacultyDetails(facultyId);
    if (!deptCode) {
      return res.json({
        success: true,
        deptCode: '',
        department,
        colleagues: [],
      });
    }

    const departmentFilter = getFacultyDepartmentFilter(deptCode);
    const [profileRows] = await db.query(
      `SELECT fp.faculty_id,
              CONCAT_WS(' ', NULLIF(fp.title, ''), fp.full_name) AS name,
              fp.designation,
              COALESCE(NULLIF(TRIM(fp.department), ''), d.dept_name) AS department
       FROM faculty_profiles fp
       JOIN users u ON u.id = fp.user_id AND u.role = 'faculty'
       JOIN departments d ON d.dept_code = ?
       WHERE ${departmentFilter.sql}
         AND UPPER(fp.faculty_id) <> ?
         AND UPPER(COALESCE(fp.designation, '')) NOT LIKE '%HOD%'`,
      [deptCode, ...departmentFilter.values, facultyId],
    );

    const [facultyRows] = await db.query(
      `SELECT f.faculty_id,
              f.name,
              f.designation,
              COALESCE(NULLIF(TRIM(d.dept_name), ''), f.dept_code) AS department
       FROM faculty f
       LEFT JOIN departments d ON d.dept_code = f.dept_code
       WHERE UPPER(TRIM(f.dept_code)) = ?
         AND f.is_hod = FALSE
         AND UPPER(f.faculty_id) <> ?`,
      [deptCode, facultyId],
    );

    const merged = new Map();
    for (const row of facultyRows) {
      const id = String(row.faculty_id || '').trim().toUpperCase();
      if (!id) continue;
      merged.set(id, {
        facultyId: id,
        name: String(row.name || id).trim(),
        designation: String(row.designation || '').trim(),
        department: String(row.department || department || deptCode).trim(),
        deptCode,
      });
    }
    for (const row of profileRows) {
      const id = String(row.faculty_id || '').trim().toUpperCase();
      if (!id) continue;
      merged.set(id, {
        facultyId: id,
        name: String(row.name || id).trim(),
        designation: String(row.designation || '').trim(),
        department: String(row.department || department || deptCode).trim(),
        deptCode,
      });
    }

    const colleagues = Array.from(merged.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );

    res.set('Cache-Control', 'no-store');
    return res.json({
      success: true,
      deptCode,
      department,
      colleagues,
    });
  } catch (error) {
    console.error('Error loading department colleagues:', error);
    return res.status(500).json({ message: 'Failed to load department faculty list.' });
  }
};

exports.createFacultyLeave = async (req, res) => {
  try {
    await ensureFacultyLeaveTable();
    if (req.user?.role !== 'faculty') {
      return res.status(403).json({ message: 'Faculty access is required.' });
    }
    const facultyId = String(req.user?.username || req.user?.id || '')
      .trim()
      .toUpperCase();
    if (!facultyId) {
      return res.status(400).json({ message: 'Faculty ID is unavailable.' });
    }

    const body = req.body || {};
    const leaveType = String(body.leaveType || '').trim();
    const fromDate = String(body.fromDate || '').trim();
    const toDate = String(body.toDate || '').trim();
    const numberOfDays = Number(body.numberOfDays);
    const reason = String(body.reason || '').trim();
    const alternateArrangement = String(body.alternateArrangement || '').trim();

    if (!leaveType || leaveType.length > 80) {
      return res.status(400).json({ message: 'Select a valid leave type.' });
    }
    if (!isValidIsoDate(fromDate) || !isValidIsoDate(toDate)) {
      return res.status(400).json({ message: 'Provide valid leave start and end dates.' });
    }
    if (toDate < fromDate) {
      return res.status(400).json({
        message: 'Leave end date cannot be earlier than the start date.',
      });
    }
    if (!Number.isFinite(numberOfDays) || numberOfDays <= 0 || numberOfDays > 365) {
      return res.status(400).json({ message: 'Specify a valid number of days for leave.' });
    }
    if (!reason) {
      return res.status(400).json({ message: 'Reason for leave is required.' });
    }
    if (reason.length > 2000 || alternateArrangement.length > 255) {
      return res.status(400).json({ message: 'Leave input exceeds maximum allowed length.' });
    }

    const { facultyName, department, deptCode } = await resolveFacultyDetails(facultyId);

    const [insertResult] = await db.query(
      `INSERT INTO faculty_leave_requests (
        faculty_id, faculty_name, dept_code, department,
        leave_type, from_date, to_date, number_of_days,
        reason, alternate_arrangement, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')`,
      [
        facultyId,
        facultyName,
        deptCode,
        department,
        leaveType,
        fromDate,
        toDate,
        Number(numberOfDays.toFixed(1)),
        reason,
        alternateArrangement,
      ],
    );

    const [[createdRow]] = await db.query(
      `SELECT id, faculty_id, faculty_name, dept_code, department,
              leave_type, from_date, to_date, number_of_days,
              reason, alternate_arrangement, status, reviewed_by, reviewed_at, created_at
       FROM faculty_leave_requests
       WHERE id = ?
       LIMIT 1`,
      [insertResult.insertId],
    );

    const [facultyLeaveRows] = await db.query(
      `SELECT id, leave_type, status, number_of_days
       FROM faculty_leave_requests
       WHERE UPPER(faculty_id) = ?`,
      [facultyId],
    );

    return res.status(201).json({
      success: true,
      message: 'Leave request submitted to the HOD.',
      leaveRequest: formatLeaveRow(createdRow),
      leaveSummary: computeLeaveSummary(facultyLeaveRows),
    });
  } catch (error) {
    console.error('Error submitting faculty leave request:', error);
    return res.status(500).json({ message: 'Failed to submit leave request.' });
  }
};

exports.listHodLeaves = async (req, res) => {
  try {
    await ensureFacultyLeaveTable();
    const hod = await resolveHodDepartment(req, res);
    if (!hod) return;

    const deptNames = hod.allowedDepartmentNames.length
      ? hod.allowedDepartmentNames
      : ['__NONE__'];

    const [rows] = await db.query(
      `SELECT id, faculty_id, faculty_name, dept_code, department,
              leave_type, from_date, to_date, number_of_days,
              reason, alternate_arrangement, status, reviewed_by, reviewed_at, created_at
       FROM faculty_leave_requests
       WHERE UPPER(TRIM(dept_code)) = ?
          OR UPPER(TRIM(department)) IN (?)
       ORDER BY
         CASE WHEN status = 'Pending' THEN 0 ELSE 1 END,
         created_at DESC,
         id DESC`,
      [hod.deptCode, deptNames],
    );

    res.set('Cache-Control', 'no-store');
    return res.json({
      success: true,
      leaveRequests: rows.map(formatLeaveRow),
      leaveSummary: computeLeaveSummary(rows),
    });
  } catch (error) {
    console.error('Error loading HOD leave requests:', error);
    return res.status(500).json({ message: 'Failed to load faculty leave requests.' });
  }
};

exports.reviewHodLeave = async (req, res) => {
  try {
    await ensureFacultyLeaveTable();
    const hod = await resolveHodDepartment(req, res);
    if (!hod) return;

    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'Invalid leave request ID.' });
    }

    const status = String(req.body?.status || '').trim();
    if (!ALLOWED_REVIEW_STATUSES.has(status)) {
      return res.status(400).json({ message: 'Leave decision must be Approved or Rejected.' });
    }

    const [[existing]] = await db.query(
      `SELECT id, faculty_id, dept_code, department, status
       FROM faculty_leave_requests
       WHERE id = ?
       LIMIT 1`,
      [id],
    );

    if (!existing) {
      return res.status(404).json({ message: 'Leave request not found.' });
    }

    const rowDeptCode = String(existing.dept_code || '').trim().toUpperCase();
    const rowDeptName = String(existing.department || '').trim().toUpperCase();
    const belongsToHod =
      rowDeptCode === hod.deptCode ||
      hod.allowedDepartmentNames.includes(rowDeptName);

    if (!belongsToHod) {
      return res.status(403).json({
        message: 'You can only review leave requests from your own department.',
      });
    }

    if (existing.status !== 'Pending') {
      return res.status(409).json({
        message: `This leave request has already been ${existing.status.toLowerCase()}.`,
      });
    }

    await db.query(
      `UPDATE faculty_leave_requests
       SET status = ?, reviewed_by = ?, reviewed_at = NOW()
       WHERE id = ?`,
      [status, hod.hodId, id],
    );

    const [[updatedRow]] = await db.query(
      `SELECT id, faculty_id, faculty_name, dept_code, department,
              leave_type, from_date, to_date, number_of_days,
              reason, alternate_arrangement, status, reviewed_by, reviewed_at, created_at
       FROM faculty_leave_requests
       WHERE id = ?
       LIMIT 1`,
      [id],
    );

    const [facultyLeaveRows] = await db.query(
      `SELECT id, leave_type, status, number_of_days
       FROM faculty_leave_requests
       WHERE UPPER(faculty_id) = ?`,
      [String(updatedRow?.faculty_id || existing.faculty_id || '').trim().toUpperCase()],
    );

    return res.json({
      success: true,
      message: `Leave request ${status.toLowerCase()}.`,
      leaveRequest: formatLeaveRow(updatedRow),
      leaveSummary: computeLeaveSummary(facultyLeaveRows),
    });
  } catch (error) {
    console.error('Error updating HOD leave status:', error);
    return res.status(500).json({ message: 'Failed to update leave request status.' });
  }
};
