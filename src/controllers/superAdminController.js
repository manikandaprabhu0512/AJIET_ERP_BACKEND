const db = require('../config/db');
const { ensureAccountBlockColumns } = require('../services/accountBlockSchema');
const { isLegacyHash } = require('../services/passwords');
const {
  getStudentProfileEditStatus,
  setStudentProfileEditStatus,
} = require('../services/studentEditPermission');
const {
  facultyDepartmentAliases,
  getStudentBranchValues,
} = require('../services/departmentScope');

function parseJsonObject(raw) {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function resolveDeptCodeForName(departmentName, departments) {
  const target = String(departmentName || '').trim().toUpperCase();
  if (!target) return '';

  const direct = departments.find(
    (d) =>
      String(d.dept_code || '').trim().toUpperCase() === target ||
      String(d.dept_name || '').trim().toUpperCase() === target,
  );
  if (direct) return String(direct.dept_code || '').trim().toUpperCase();

  for (const [code, aliases] of Object.entries(facultyDepartmentAliases)) {
    if (aliases.some((alias) => alias.trim().toUpperCase() === target)) {
      return code;
    }
  }
  for (const d of departments) {
    const allowed = getStudentBranchValues(d.dept_code, d.dept_name);
    if (allowed.includes(target)) {
      return String(d.dept_code || '').trim().toUpperCase();
    }
  }
  return '';
}

function formatMobile(dialCode, digitsOrRaw) {
  const raw = String(digitsOrRaw || '').trim();
  if (!raw) return '';
  if (raw.startsWith('+')) return raw;
  const dial = String(dialCode || '+91').trim() || '+91';
  return `${dial} ${raw}`;
}

function normalizeEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

function cleanPhoneInput(raw) {
  return String(raw || '').replace(/[^\d+\s-]/g, '').trim();
}

async function getSafeDepartments() {
  const [rows] = await db.query(
    'SELECT dept_code, dept_name FROM departments ORDER BY dept_name ASC',
  );
  return rows;
}

exports.getPassword = async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.user?.role !== 'superadmin')
    return res.status(403).json({ message: 'Super Admin privileges required.' });
  const { role, id } = req.params;
  if (!['student', 'faculty', 'hod'].includes(role) || !String(id || '').trim())
    return res.status(400).json({ message: 'Select a student, faculty or HOD account.' });
  try {
    const identifier = id.trim().toUpperCase();
    // Match the same users-first credential source used by login.
    const [users] = await db.query(
      'SELECT password_hash FROM users WHERE UPPER(username) = ? AND role = ? LIMIT 1',
      [identifier, role],
    );
    let account = users[0];
    if (!account && role !== 'student') {
      const [faculty] = await db.query(
        'SELECT password_hash FROM faculty WHERE UPPER(faculty_id) = ? AND is_hod = ? LIMIT 1',
        [identifier, role === 'hod'],
      );
      account = faculty[0];
    }
    if (!account) return res.status(404).json({ message: 'Account not found.' });
    if (isLegacyHash(account.password_hash))
      return res.status(409).json({ message: 'This account still has a legacy hashed password. Its password will be viewable after a password change.' });
    return res.json({ password: account.password_hash });
  } catch {
    return res.status(500).json({ message: 'Unable to load the password.' });
  }
};

exports.getDirectory = async (req, res) => {
  try {
    await ensureAccountBlockColumns(db);

    const departments = await getSafeDepartments();
    const deptNameByCode = new Map(
      departments.map((d) => [String(d.dept_code).toUpperCase(), d.dept_name]),
    );

    const [studentRows] = await db.query(
      `SELECT sp.id, sp.user_id, sp.usn, sp.full_name, sp.email,
              sp.mobile_country_code, sp.mobile, sp.branch,
              sp.enrolled_year, sp.academic_year, sp.current_semester, sp.section,
              sp.program_type, u.is_blocked
       FROM student_profiles sp
       JOIN users u ON u.id = sp.user_id
       ORDER BY sp.enrolled_year DESC, sp.branch ASC, sp.usn ASC`,
    );

    const students = studentRows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      usn: row.usn,
      name: row.full_name,
      email: row.email,
      mobileCountryCode: row.mobile_country_code || '+91',
      mobile: row.mobile || '',
      mobileDisplay: formatMobile(row.mobile_country_code, row.mobile),
      branch: row.branch || '',
      deptCode: resolveDeptCodeForName(row.branch, departments),
      enrolledYear: row.enrolled_year || '',
      academicYear: row.academic_year || '',
      semester: row.current_semester || '',
      section: row.section || '',
      programType: row.program_type || 'UG',
      isBlocked: Boolean(row.is_blocked),
    }));

    const [profileFacultyRows] = await db.query(
      `SELECT fp.user_id, fp.faculty_id, fp.title, fp.full_name,
              fp.department, fp.designation, fp.registration_data,
              u.email, u.is_blocked
       FROM faculty_profiles fp
       JOIN users u ON u.id = fp.user_id AND u.role = 'faculty'`,
    );

    const [coreFacultyRows] = await db.query(
      `SELECT f.faculty_id, f.name, f.dept_code, f.designation, f.email, f.mobile,
              f.is_hod, f.is_blocked, d.dept_name,
              hp.title AS hod_title, hp.full_name AS hod_full_name,
              hp.mobile_country_code AS hod_dial_code, hp.mobile AS hod_mobile,
              hp.is_active AS hod_is_active, hp.completed_at AS hod_completed_at
       FROM faculty f
       LEFT JOIN departments d ON d.dept_code = f.dept_code
       LEFT JOIN hod_profiles hp ON UPPER(hp.faculty_id) = UPPER(f.faculty_id)
       ORDER BY f.is_hod DESC, f.dept_code ASC, f.faculty_id ASC`,
    );

    const coreById = new Map(
      coreFacultyRows.map((row) => [
        String(row.faculty_id || '').trim().toUpperCase(),
        row,
      ]),
    );

    const facultyMap = new Map();

    for (const row of coreFacultyRows) {
      if (row.is_hod) continue;
      const id = String(row.faculty_id || '').trim().toUpperCase();
      const deptCode = String(row.dept_code || '').trim().toUpperCase();
      facultyMap.set(id, {
        facultyId: id,
        userId: null,
        name: String(row.name || id).trim(),
        title: '',
        fullName: String(row.name || id).trim(),
        deptCode,
        department: row.dept_name || deptNameByCode.get(deptCode) || deptCode,
        designation: row.designation || '',
        email: row.email || '',
        mobileCountryCode: '+91',
        mobile: row.mobile || '',
        mobileDisplay: formatMobile('+91', row.mobile),
        isBlocked: Boolean(row.is_blocked),
        source: 'faculty',
      });
    }

    for (const row of profileFacultyRows) {
      const id = String(row.faculty_id || '').trim().toUpperCase();
      const reg = parseJsonObject(row.registration_data);
      const core = coreById.get(id);
      const deptCode =
        resolveDeptCodeForName(row.department, departments) ||
        String(core?.dept_code || '').trim().toUpperCase();
      const mobileDial = reg.mobileCountryCode || '+91';
      const rawMobile = reg.mobile || reg.phone || core?.mobile || '';
      const displayName = `${row.title ? `${row.title} ` : ''}${row.full_name || ''}`.trim();

      facultyMap.set(id, {
        facultyId: id,
        userId: row.user_id,
        name: displayName || id,
        title: row.title || '',
        fullName: row.full_name || '',
        deptCode,
        department: row.department || deptNameByCode.get(deptCode) || deptCode,
        designation: row.designation || core?.designation || '',
        email: row.email || reg.email || core?.email || '',
        mobileCountryCode: mobileDial,
        mobile: rawMobile,
        mobileDisplay: formatMobile(mobileDial, rawMobile),
        isBlocked: Boolean(row.is_blocked || core?.is_blocked),
        source: 'registered',
      });
    }

    const faculties = Array.from(facultyMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );

    const hods = coreFacultyRows
      .filter((row) => Boolean(row.is_hod))
      .map((row) => {
        const id = String(row.faculty_id || '').trim().toUpperCase();
        const deptCode = String(row.dept_code || '').trim().toUpperCase();
        const fullName = row.hod_full_name
          ? `${row.hod_title ? `${row.hod_title} ` : ''}${row.hod_full_name}`.trim()
          : row.name;
        const mobileDial = row.hod_dial_code || '+91';
        const rawMobile = row.hod_mobile || row.mobile || '';
        const isInactive =
          row.hod_is_active !== null &&
          row.hod_is_active !== undefined &&
          Number(row.hod_is_active) === 0;

        return {
          facultyId: id,
          name: String(fullName || id).trim(),
          title: row.hod_title || '',
          fullName: row.hod_full_name || row.name || '',
          deptCode,
          department: row.dept_name || deptNameByCode.get(deptCode) || deptCode,
          designation: row.designation || 'Head of Department',
          email: row.email || '',
          mobileCountryCode: mobileDial,
          mobile: rawMobile,
          mobileDisplay: formatMobile(mobileDial, rawMobile),
          profileCompleted: Boolean(row.hod_completed_at),
          isBlocked: Boolean(row.is_blocked) || isInactive,
        };
      });

    const enrolledYears = [
      ...new Set(students.map((s) => s.enrolledYear).filter(Boolean)),
    ].sort((a, b) => b.localeCompare(a));

    const branchOptions = [
      ...new Set([
        ...departments.map((d) => d.dept_name),
        ...students.map((s) => s.branch).filter(Boolean),
      ]),
    ].sort((a, b) => a.localeCompare(b));

    const studentProfileEdit = await getStudentProfileEditStatus(db);

    res.set('Cache-Control', 'no-store');
    return res.json({
      success: true,
      departments: departments.map((d) => ({
        deptCode: d.dept_code,
        deptName: d.dept_name,
      })),
      enrolledYears,
      branchOptions,
      students,
      faculties,
      hods,
      studentProfileEditEnabled: studentProfileEdit.enabled,
      studentProfileEditMeta: studentProfileEdit,
    });
  } catch (error) {
    console.error('Error loading Super Admin directory:', error);
    return res.status(500).json({ message: 'Failed to load user directory.' });
  }
};

exports.updateStudent = async (req, res) => {
  let connection;
  try {
    await ensureAccountBlockColumns(db);
    const usnParam = String(req.params.id || '').trim().toUpperCase();
    const {
      name,
      email,
      mobile,
      branch,
      enrolledYear,
      semester,
      section,
    } = req.body || {};

    const cleanName = String(name || '').trim();
    const cleanEmail = normalizeEmail(email);
    const cleanMobile = cleanPhoneInput(mobile);
    const cleanBranch = String(branch || '').trim();
    const cleanYear = String(enrolledYear || '').trim();
    const cleanSem = String(semester || '').trim();
    const cleanSection = String(section || '').trim();

    if (!cleanName || !cleanEmail || !cleanMobile || !cleanBranch) {
      return res.status(400).json({
        message: 'Name, email, mobile number, and department/branch are required.',
      });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      return res.status(400).json({ message: 'Enter a valid email address.' });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [[existing]] = await connection.query(
      'SELECT user_id, usn FROM student_profiles WHERE UPPER(usn) = ? LIMIT 1',
      [usnParam],
    );
    if (!existing) {
      await connection.rollback();
      return res.status(404).json({ message: 'Student record not found.' });
    }

    await connection.query(
      `UPDATE users SET email = ? WHERE id = ?`,
      [cleanEmail, existing.user_id],
    );
    await connection.query(
      `UPDATE student_profiles
       SET full_name = ?, email = ?, mobile = ?, branch = ?,
           enrolled_year = COALESCE(NULLIF(?, ''), enrolled_year),
           current_semester = COALESCE(NULLIF(?, ''), current_semester),
           section = COALESCE(NULLIF(?, ''), section)
       WHERE user_id = ?`,
      [
        cleanName,
        cleanEmail,
        cleanMobile,
        cleanBranch,
        cleanYear,
        cleanSem,
        cleanSection,
        existing.user_id,
      ],
    );

    await connection.commit();
    return res.json({ success: true, message: `Updated student ${existing.usn}.` });
  } catch (error) {
    if (connection) await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'This email address is already used by another account.' });
    }
    console.error('Error updating student:', error);
    return res.status(500).json({ message: 'Failed to update student details.' });
  } finally {
    if (connection) connection.release();
  }
};

exports.updateFaculty = async (req, res) => {
  let connection;
  try {
    await ensureAccountBlockColumns(db);
    const facultyId = String(req.params.id || '').trim().toUpperCase();
    const { name, email, mobile, department, designation } = req.body || {};

    const cleanName = String(name || '').trim();
    const cleanEmail = normalizeEmail(email);
    const cleanMobile = cleanPhoneInput(mobile);
    const cleanDept = String(department || '').trim();
    const cleanDesig = String(designation || '').trim();

    if (!cleanName || !cleanEmail || !cleanDept) {
      return res.status(400).json({
        message: 'Faculty name, email, and department are required.',
      });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      return res.status(400).json({ message: 'Enter a valid email address.' });
    }

    const departments = await getSafeDepartments();
    const resolvedDeptCode = resolveDeptCodeForName(cleanDept, departments);

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [[profileRow]] = await connection.query(
      `SELECT user_id, title, full_name, registration_data
       FROM faculty_profiles
       WHERE UPPER(faculty_id) = ?
       LIMIT 1`,
      [facultyId],
    );
    const [[coreRow]] = await connection.query(
      `SELECT faculty_id FROM faculty WHERE UPPER(faculty_id) = ? AND is_hod = FALSE LIMIT 1`,
      [facultyId],
    );

    if (!profileRow && !coreRow) {
      await connection.rollback();
      return res.status(404).json({ message: 'Faculty record not found.' });
    }

    if (profileRow) {
      const reg = parseJsonObject(profileRow.registration_data);
      const updatedReg = {
        ...reg,
        fullName: cleanName,
        email: cleanEmail,
        mobile: cleanMobile,
        department: cleanDept,
        designation: cleanDesig || reg.designation || '',
      };

      await connection.query(
        'UPDATE users SET email = ? WHERE id = ?',
        [cleanEmail, profileRow.user_id],
      );
      await connection.query(
        `UPDATE faculty_profiles
         SET title = '',
             full_name = ?,
             department = ?,
             designation = COALESCE(NULLIF(?, ''), designation),
             registration_data = ?
         WHERE user_id = ?`,
        [cleanName, cleanDept, cleanDesig, JSON.stringify(updatedReg), profileRow.user_id],
      );
    }

    if (coreRow) {
      await connection.query(
        `UPDATE faculty
         SET name = ?,
             dept_code = COALESCE(NULLIF(?, ''), dept_code),
             designation = COALESCE(NULLIF(?, ''), designation),
             email = ?,
             mobile = ?
         WHERE UPPER(faculty_id) = ? AND is_hod = FALSE`,
        [cleanName, resolvedDeptCode, cleanDesig, cleanEmail, cleanMobile, facultyId],
      );
    }

    await connection.commit();
    return res.json({ success: true, message: `Updated faculty ${facultyId}.` });
  } catch (error) {
    if (connection) await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'This email address is already used by another account.' });
    }
    console.error('Error updating faculty:', error);
    return res.status(500).json({ message: 'Failed to update faculty details.' });
  } finally {
    if (connection) connection.release();
  }
};

exports.updateHod = async (req, res) => {
  let connection;
  try {
    await ensureAccountBlockColumns(db);
    const hodId = String(req.params.id || '').trim().toUpperCase();
    const { name, deptCode, email, mobile } = req.body || {};

    const cleanName = String(name || '').trim();
    const cleanDeptCode = String(deptCode || '').trim().toUpperCase();
    const cleanEmail = normalizeEmail(email);
    const cleanMobile = cleanPhoneInput(mobile);

    if (!cleanName || !cleanDeptCode || !cleanEmail) {
      return res.status(400).json({
        message: 'HOD name, department, and email are required.',
      });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      return res.status(400).json({ message: 'Enter a valid email address.' });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [[hodRow]] = await connection.query(
      'SELECT faculty_id FROM faculty WHERE UPPER(faculty_id) = ? AND is_hod = TRUE LIMIT 1',
      [hodId],
    );
    if (!hodRow) {
      await connection.rollback();
      return res.status(404).json({ message: 'HOD record not found.' });
    }

    const [[deptRow]] = await connection.query(
      'SELECT dept_code FROM departments WHERE dept_code = ? LIMIT 1',
      [cleanDeptCode],
    );
    if (!deptRow) {
      await connection.rollback();
      return res.status(400).json({ message: 'Select a valid department.' });
    }

    await connection.query(
      `UPDATE faculty
       SET name = ?, dept_code = ?, email = ?, mobile = ?
       WHERE UPPER(faculty_id) = ? AND is_hod = TRUE`,
      [cleanName, cleanDeptCode, cleanEmail, cleanMobile, hodId],
    );

    await connection.query(
      `UPDATE hod_profiles
       SET title = '', full_name = ?, mobile = ?
       WHERE UPPER(faculty_id) = ?`,
      [cleanName, cleanMobile, hodId],
    );

    await connection.commit();
    return res.json({ success: true, message: `Updated HOD ${hodId}.` });
  } catch (error) {
    if (connection) await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'This email address is already used by another account.' });
    }
    console.error('Error updating HOD:', error);
    return res.status(500).json({ message: 'Failed to update HOD details.' });
  } finally {
    if (connection) connection.release();
  }
};

exports.toggleRestrict = async (req, res) => {
  let connection;
  try {
    await ensureAccountBlockColumns(db);
    const role = String(req.params.role || '').trim().toLowerCase();
    const identifier = String(req.params.id || '').trim().toUpperCase();
    const blocked = Boolean(req.body?.blocked);

    if (!['student', 'faculty', 'hod'].includes(role) || !identifier) {
      return res.status(400).json({ message: 'Valid role and identifier are required.' });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    let affected = 0;

    if (role === 'student') {
      const [result] = await connection.query(
        `UPDATE users u
         JOIN student_profiles sp ON sp.user_id = u.id
         SET u.is_blocked = ?
         WHERE UPPER(sp.usn) = ?`,
        [blocked ? 1 : 0, identifier],
      );
      affected = result.affectedRows;
    } else if (role === 'faculty') {
      const [userRes] = await connection.query(
        `UPDATE users SET is_blocked = ?
         WHERE UPPER(username) = ? AND role = 'faculty'`,
        [blocked ? 1 : 0, identifier],
      );
      const [facRes] = await connection.query(
        `UPDATE faculty SET is_blocked = ?
         WHERE UPPER(faculty_id) = ? AND is_hod = FALSE`,
        [blocked ? 1 : 0, identifier],
      );
      affected = userRes.affectedRows + facRes.affectedRows;
    } else if (role === 'hod') {
      const [facRes] = await connection.query(
        `UPDATE faculty SET is_blocked = ?
         WHERE UPPER(faculty_id) = ? AND is_hod = TRUE`,
        [blocked ? 1 : 0, identifier],
      );
      await connection.query(
        `UPDATE hod_profiles SET is_active = ? WHERE UPPER(faculty_id) = ?`,
        [blocked ? 0 : 1, identifier],
      );
      affected = facRes.affectedRows;
    }

    if (affected === 0) {
      await connection.rollback();
      return res.status(404).json({ message: 'Account not found.' });
    }

    await connection.commit();
    return res.json({
      success: true,
      isBlocked: blocked,
      message: blocked
        ? `${identifier} has been restricted from signing in.`
        : `${identifier} has been unblocked.`,
    });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('Error toggling restriction:', error);
    return res.status(500).json({ message: 'Failed to update account status.' });
  } finally {
    if (connection) connection.release();
  }
};

exports.deleteAccount = async (req, res) => {
  let connection;
  try {
    await ensureAccountBlockColumns(db);
    const role = String(req.params.role || '').trim().toLowerCase();
    const identifier = String(req.params.id || '').trim().toUpperCase();

    if (!['student', 'faculty', 'hod'].includes(role) || !identifier) {
      return res.status(400).json({ message: 'Valid role and identifier are required.' });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    let affected = 0;

    if (role === 'student') {
      const [[student]] = await connection.query(
        'SELECT user_id FROM student_profiles WHERE UPPER(usn) = ? LIMIT 1',
        [identifier],
      );
      if (student) {
        await connection.query(
          'DELETE FROM practical_batch_students WHERE UPPER(usn) = ?',
          [identifier],
        ).catch(() => {});
        const [delRes] = await connection.query(
          'DELETE FROM users WHERE id = ?',
          [student.user_id],
        );
        affected = delRes.affectedRows;
      }
    } else if (role === 'faculty') {
      const [[profileRow]] = await connection.query(
        'SELECT user_id FROM faculty_profiles WHERE UPPER(faculty_id) = ? LIMIT 1',
        [identifier],
      );
      if (profileRow) {
        await connection.query(
          'DELETE FROM faculty_profiles WHERE user_id = ?',
          [profileRow.user_id],
        );
        const [delUser] = await connection.query(
          "DELETE FROM users WHERE id = ? AND role = 'faculty'",
          [profileRow.user_id],
        );
        affected += delUser.affectedRows;
      }
      const [delFac] = await connection.query(
        'DELETE FROM faculty WHERE UPPER(faculty_id) = ? AND is_hod = FALSE',
        [identifier],
      );
      affected += delFac.affectedRows;
    } else if (role === 'hod') {
      await connection.query(
        'DELETE FROM hod_profiles WHERE UPPER(faculty_id) = ?',
        [identifier],
      );
      const [delHod] = await connection.query(
        'DELETE FROM faculty WHERE UPPER(faculty_id) = ? AND is_hod = TRUE',
        [identifier],
      );
      affected = delHod.affectedRows;
    }

    if (affected === 0) {
      await connection.rollback();
      return res.status(404).json({ message: 'Account not found.' });
    }

    await connection.commit();
    return res.json({
      success: true,
      message: `${identifier} has been deleted permanently.`,
    });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('Error deleting account:', error);
    return res.status(500).json({ message: 'Failed to delete account.' });
  } finally {
    if (connection) connection.release();
  }
};

exports.toggleStudentProfileEdit = async (req, res) => {
  try {
    const { enabled } = req.body || {};
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ message: 'Enabled flag (boolean) is required.' });
    }
    const actor = req.user?.username || 'admin';
    const status = await setStudentProfileEditStatus(db, enabled, actor);
    return res.json({
      success: true,
      enabled: status.enabled,
      meta: status,
      message: status.enabled
        ? 'Student profile editing enabled. Students have been notified.'
        : 'Student profile editing disabled.',
    });
  } catch (error) {
    console.error('Error toggling student profile edit permission:', error);
    return res.status(500).json({ message: 'Failed to update student edit permission.' });
  }
};
