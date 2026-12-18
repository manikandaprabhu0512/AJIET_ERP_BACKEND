const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { createFirstLoginService } = require('../services/firstLoginOtp');
const { sendFirstLoginOtp } = require('../services/otpMailer');
const firstLogin = createFirstLoginService(db, sendFirstLoginOtp);
const { createHodProfileService } = require('../services/hodProfiles');
const hodProfiles = createHodProfileService(db);
const { RegistrationImageError, uploadRegistrationImages, deleteRegistrationImages } = require('../services/registrationImages');
const { ensureDefaultSuperAdmin } = require('../services/superAdminSeed');
const { ensureAccountBlockColumns } = require('../services/accountBlockSchema');
const {
  getStudentProfileEditStatus,
  markStudentEditNoticeRead,
} = require('../services/studentEditPermission');

// Helper to generate JWT token
const generateToken = (user) => {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role, email: user.email },
    process.env.JWT_SECRET || 'ajiet_super_secret_jwt_key_2026_secure',
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
};

// Helper to validate phone numbers (strictly 10 digits for Indian +91 numbers)
const phoneValidationError = (number, dialCode = '+91') => {
  const cleanNumber = typeof number === 'string' ? number.replace(/\D/g, '') : '';
  const cleanDial = typeof dialCode === 'string' && dialCode.trim() ? dialCode.trim() : '+91';
  if (!cleanNumber) return '';
  if (cleanDial === '+91') {
    return /^\d{10}$/.test(cleanNumber) ? '' : 'Indian phone numbers must contain 10 digits.';
  }
  const dialDigits = cleanDial.replace(/\D/g, '');
  return /^\d{6,15}$/.test(cleanNumber) && dialDigits.length + cleanNumber.length <= 15
    ? ''
    : 'Enter a valid phone number (6 to 15 digits including country code).';
};

// 1. Register a new student
exports.registerStudent = async (req, res) => {
  let connection;
  let committed = false;
  const uploadedIds = [];
  try {
    const data = req.body || {};
    const parentContactType = data.parentContactType || 'Parents';
    if (!['Parents', 'Guardian'].includes(parentContactType)) {
      return res.status(400).json({ message: 'Select Parents or Guardian.' });
    }
    const isGuardian = parentContactType === 'Guardian';
    const usn = typeof data.usn === 'string' ? data.usn.trim().toUpperCase() : '';
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const abcId = typeof data.abcId === 'string' ? data.abcId.trim() : '';
    const aadhaarNumber = typeof data.aadhaarNumber === 'string' ? data.aadhaarNumber.replace(/\D/g, '') : '';
    const mobileCountryCode = typeof data.mobileCountryCode === 'string' && data.mobileCountryCode.trim()
      ? data.mobileCountryCode.trim()
      : '+91';
    const mobile = typeof data.mobile === 'string' ? data.mobile.replace(/\D/g, '') : '';
    const fatherMobileCountryCode = typeof data.fatherMobileCountryCode === 'string' && data.fatherMobileCountryCode.trim()
      ? data.fatherMobileCountryCode.trim()
      : '+91';
    const fatherMobile = typeof data.fatherMobile === 'string' ? data.fatherMobile.replace(/\D/g, '') : '';
    const motherMobileCountryCode = typeof data.motherMobileCountryCode === 'string' && data.motherMobileCountryCode.trim()
      ? data.motherMobileCountryCode.trim()
      : '+91';
    const motherMobile = isGuardian
      ? ''
      : (typeof data.motherMobile === 'string' ? data.motherMobile.replace(/\D/g, '') : '');
    const pgContactCountryCode = typeof data.pgContactCountryCode === 'string' && data.pgContactCountryCode.trim()
      ? data.pgContactCountryCode.trim()
      : '+91';
    const pgContactNumber = typeof data.pgContactNumber === 'string' ? data.pgContactNumber.replace(/\D/g, '') : '';
    const rawPassword = data.password || usn; // Defaults to USN as initial password

    if (!usn || !email || !data.fullName) {
      return res.status(400).json({ message: 'USN, Email, and Student Name are required.' });
    }
    if (!/^\d{12}$/.test(aadhaarNumber)) {
      return res.status(400).json({ message: 'Aadhaar Card number must be strictly 12 digits.' });
    }
    if (!mobile) {
      return res.status(400).json({ message: 'Student mobile number is required.' });
    }
    const mobileError = phoneValidationError(mobile, mobileCountryCode);
    if (mobileError) {
      return res.status(400).json({ message: mobileError });
    }
    const fatherMobileError = phoneValidationError(fatherMobile, fatherMobileCountryCode);
    if (fatherMobileError) {
      return res.status(400).json({ message: fatherMobileError });
    }
    const motherMobileError = phoneValidationError(motherMobile, motherMobileCountryCode);
    if (motherMobileError) {
      return res.status(400).json({ message: motherMobileError });
    }
    const pgContactError = phoneValidationError(pgContactNumber, pgContactCountryCode);
    if (pgContactError) {
      return res.status(400).json({ message: pgContactError });
    }
    if (abcId && !/^\d{12}$/.test(abcId)) {
      return res.status(400).json({ message: 'ABC ID must be exactly 12 digits when provided.' });
    }

    // Check if USN or Email already registered
    const [existingUsers] = await db.query(
      'SELECT id FROM users WHERE username = ? OR email = ? LIMIT 1',
      [usn, email]
    );

    if (existingUsers.length > 0) {
      return res.status(409).json({ message: 'A student with this USN or Email is already registered.' });
    }

    // Check if Student Mobile Number is already registered
    const [existingMobile] = await db.query(
      `SELECT user_id FROM student_profiles
       WHERE TRIM(mobile) = ? AND COALESCE(NULLIF(TRIM(mobile_country_code), ''), '+91') = ?
       LIMIT 1`,
      [mobile, mobileCountryCode]
    );
    if (existingMobile.length > 0) {
      return res.status(409).json({ message: 'This student mobile number is already registered.' });
    }

    // Check if Aadhaar Number is already registered
    const [existingAadhaar] = await db.query(
      'SELECT user_id FROM student_profiles WHERE TRIM(aadhaar_number) = ? LIMIT 1',
      [aadhaarNumber]
    );
    if (existingAadhaar.length > 0) {
      return res.status(409).json({ message: 'This Aadhaar number is already registered.' });
    }

    if (abcId) {
      const [existingAbcId] = await db.query(
        'SELECT user_id FROM student_profiles WHERE abc_id = ? LIMIT 1',
        [abcId]
      );
      if (existingAbcId.length > 0) {
        return res.status(409).json({ message: 'This ABC ID is already registered.' });
      }
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(rawPassword, salt);
    const [photoPublicId, signaturePublicId] = await uploadRegistrationImages(req.files, 'student', uploadedIds);

    connection = await db.getConnection();
    await connection.beginTransaction();

    // Insert into users table
    const [userResult] = await connection.query(
      `INSERT INTO users (username, email, password_hash, role)
       VALUES (?, ?, ?, 'student')`,
      [usn, email, passwordHash]
    );

    const newUserId = userResult.insertId;

    // Insert into student_profiles table
    await connection.query(
      `INSERT INTO student_profiles (
        user_id, usn, full_name, email, mobile_country_code, mobile, branch, section,
        current_semester, academic_year,
        enrolled_year, program_type, admission_quota, dob, gender, blood_group, religion,
        caste, category, aadhaar_number, place_of_stay, student_ssid,
        sslc_percentage, studied_kannada_in_sslc, puc_pcm_percentage, diploma_percentage, ug_cgpa, puc_total_percentage, abc_id,
        address_line1, city, district, state, pincode, pg_owner_name, pg_contact_country_code,
        pg_contact_number, pg_address, father_name, father_occupation, father_mobile_country_code,
        father_mobile, mother_name, mother_occupation, mother_mobile_country_code, mother_mobile,
        declaration_accepted, profile_photo_public_id, signature_public_id, parent_contact_type
      ) VALUES (?)`,
      [[
        newUserId,
        usn,
        data.fullName,
        email,
        mobileCountryCode,
        mobile,
        data.branch || '',
        data.section || 'Section A',
        data.currentSemester || 'Semester 1',
        data.academicYear || '2026-27',
        data.enrolledYear || '2026',
        data.programType || 'UG',
        data.admissionQuota || 'CET',
        data.dob || null,
        data.gender || '',
        data.bloodGroup || '',
        data.religion || '',
        data.caste || '',
        data.category || '',
        aadhaarNumber,
        data.placeOfStay || '',
        data.studentSsid || '',
        parseFloat(data.sslcPercentage) || null,
        data.studiedKannadaInSSLC || 'Yes',
        parseFloat(data.pucPcmPercentage) || null,
        parseFloat(data.diplomaPercentage) || null,
        data.ugCgpa ? Number(data.ugCgpa) : null,
        parseFloat(data.pucTotalPercentage) || null,
        abcId || null,
        data.addressLine1 || '',
        data.city || '',
        data.district || '',
        data.state || 'Karnataka',
        data.pincode || '',
        data.pgOwnerName || '',
        pgContactCountryCode,
        pgContactNumber,
        data.pgAddress || '',
        data.fatherName || '',
        data.fatherOccupation || '',
        fatherMobileCountryCode,
        fatherMobile,
        isGuardian ? '' : data.motherName || '',
        isGuardian ? '' : data.motherOccupation || '',
        isGuardian ? '+91' : motherMobileCountryCode,
        motherMobile,
        data.declarationAccepted !== false,
        photoPublicId,
        signaturePublicId,
        parentContactType
      ]]
    );

    const newUser = {
      id: newUserId,
      username: usn,
      email,
      role: 'student'
    };

    const token = generateToken(newUser);
    await connection.commit();
    committed = true;

    res.status(201).json({
      message: 'Student registration completed successfully.',
      token,
      user: {
        id: newUser.id,
        username: newUser.username,
        email: newUser.email,
        role: newUser.role,
        fullName: data.fullName,
        branch: data.branch
      }
    });
  } catch (error) {
    if (connection && !committed) {
      await connection.rollback().catch((rollbackError) => console.error('Student registration rollback failed:', rollbackError.code));
    }
    if (error instanceof RegistrationImageError) {
      return res.status(error.status).json({ message: error.message });
    }
    console.error('Registration error:', error);
    if (error.code === 'ER_DUP_ENTRY') {
      if (error.message.includes('unique_student_abc_id')) {
        return res.status(409).json({ message: 'This ABC ID is already registered.' });
      }
      if (error.message.includes('unique_student_mobile')) {
        return res.status(409).json({ message: 'This student mobile number is already registered.' });
      }
      if (error.message.includes('unique_student_aadhaar')) {
        return res.status(409).json({ message: 'This Aadhaar number is already registered.' });
      }
    }
    res.status(500).json({ message: 'Internal server error during registration.', error: error.message });
  } finally {
    if (connection) connection.release();
    if (!committed && uploadedIds.length) await deleteRegistrationImages(uploadedIds);
  }
};

// 2. User login (Student USN / Faculty ID / HOD ID)
exports.login = async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const { username, password } = req.body;
    if (typeof username !== 'string' || typeof password !== 'string' || password.length > 256) return res.status(400).json({ message: 'Enter a valid identifier and password.' });
    const cleanUsername = username?.trim()?.toUpperCase();

    if (!cleanUsername || !password) {
      return res.status(400).json({ message: 'Identifier and Password are required.' });
    }

    if (cleanUsername === 'ADMIN' || cleanUsername === 'ADMIN@AJIET.EDU.IN') {
      await ensureDefaultSuperAdmin(db);
    }
    await ensureAccountBlockColumns(db);

    // A. Check users table first (Students, Registered Faculty, Super Admin)
    const [userRows] = await db.query(
      `SELECT u.id, u.username, u.email, u.password_hash, u.role, u.is_first_login, u.is_blocked,
              sp.full_name AS student_full_name, sp.branch, sp.section,
              sp.current_semester, sp.academic_year,
              fp.title AS faculty_title, fp.full_name AS faculty_full_name,
              fp.department AS faculty_department, fp.designation AS faculty_designation
       FROM users u
       LEFT JOIN student_profiles sp ON u.id = sp.user_id
       LEFT JOIN faculty_profiles fp ON u.id = fp.user_id
       WHERE UPPER(u.username) = ? OR UPPER(u.email) = ?
       LIMIT 1`,
      [cleanUsername, cleanUsername]
    );

    if (userRows.length > 0) {
      const user = userRows[0];
      if (user.role === 'faculty' && !/^[A-Z]{2}\d{4}$/.test(cleanUsername)) {
        return res.status(400).json({ message: 'Faculty ID must be exactly 2 department letters followed by 4 digits (e.g. EC0001).' });
      }
      const isPasswordValid = await bcrypt.compare(password, user.password_hash);

      if (!isPasswordValid) {
        return res.status(401).json({ message: 'Invalid credentials. Incorrect password.' });
      }
      if (user.is_blocked) {
        return res.status(403).json({
          message: 'Your account has been restricted by the Super Admin.',
        });
      }


      const requiresFirstTimeFlow =
        user.role === 'superadmin' ? false : Boolean(user.is_first_login);

      const response = {
        message: 'Login successful.',
        requiresFirstTimeFlow,
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: user.role,
          subRole: user.role === 'superadmin' ? 'Super Admin' : undefined,
          category: user.role === 'faculty' ? 'faculty' : user.role,
          isFirstLogin: requiresFirstTimeFlow,
          name: user.role === 'superadmin'
            ? 'Super Admin'
            : user.role === 'faculty'
              ? `${user.faculty_title || ''} ${user.faculty_full_name || user.username}`.trim()
              : user.student_full_name || user.username,
          department: user.faculty_department || '',
          deptName: user.faculty_department || '',
          designation: user.role === 'superadmin'
            ? 'System Administrator'
            : user.faculty_designation || '',
          branch: user.branch || '',
          section: user.section || '',
          currentSemester: user.current_semester || 'Semester 1',
          academicYear: user.academic_year || '2026-27'
        }
      };
      if (requiresFirstTimeFlow && ['student', 'faculty', 'hod'].includes(response.user.role)) {
        return res.json(await firstLogin.start(response.user, 'users', user.password_hash));
      }
      if (response.user.role === 'hod') {
        const setup = await hodProfiles.prepareLogin(response.user);
        if (setup.requiresProfileCompletion) return res.json(setup);
        response.user = setup.user;
      }
      return res.json({ ...response, token: generateToken(response.user) });
    }

    // B. Check faculty / HOD table
    const [facultyRows] = await db.query(
      `SELECT f.faculty_id, f.name, f.dept_code, f.designation, f.email, f.password_hash,
              f.is_hod, f.is_first_login, f.is_blocked, d.dept_name
       FROM faculty f
       JOIN departments d ON f.dept_code = d.dept_code
       WHERE UPPER(f.faculty_id) = ?
       LIMIT 1`,
      [cleanUsername]
    );

    if (facultyRows.length > 0) {
      const faculty = facultyRows[0];
      if (!faculty.is_hod && !/^[A-Z]{2}\d{4}$/.test(cleanUsername)) {
        return res.status(400).json({ message: 'Faculty ID must be exactly 2 department letters followed by 4 digits (e.g. EC0001).' });
      }
      const isPasswordValid = await bcrypt.compare(password, faculty.password_hash);

      if (!isPasswordValid) {
        return res.status(401).json({ message: 'Invalid credentials. Incorrect password.' });
      }
      if (faculty.is_blocked) {
        return res.status(403).json({
          message: 'Your account has been restricted by the Super Admin.',
        });
      }

      const role = faculty.is_hod ? 'hod' : 'faculty';
      if (role === 'hod') {
        const [[profile]] = await db.query('SELECT is_active FROM hod_profiles WHERE faculty_id = ?', [faculty.faculty_id]);
        if (profile && !profile.is_active) return res.status(403).json({ message: 'This HOD account is inactive. Please contact the administrator.' });
      }
      const userPayload = {
        id: faculty.faculty_id,
        username: faculty.faculty_id,
        email: faculty.email,
        role: role
      };


      const requiresFirstTimeFlow = Boolean(faculty.is_first_login);

      const response = {
        message: 'Login successful.',
        requiresFirstTimeFlow,
        user: {
          id: faculty.faculty_id,
          username: faculty.faculty_id,
          email: faculty.email,
          role: role, // 'hod' or 'faculty'
          subRole: faculty.is_hod ? 'HOD' : 'Subject Teacher',
          category: faculty.is_hod ? 'department' : 'faculty',
          isHod: faculty.is_hod,
          isFirstLogin: requiresFirstTimeFlow,
          name: faculty.name,
          designation: faculty.designation,
          deptCode: faculty.dept_code,
          deptName: faculty.dept_name
        }
      };
      if (requiresFirstTimeFlow && ['faculty', 'hod'].includes(role)) {
        return res.json(await firstLogin.start(response.user, 'faculty', faculty.password_hash));
      }
      if (response.user.role === 'hod') {
        const setup = await hodProfiles.prepareLogin(response.user);
        if (setup.requiresProfileCompletion) return res.json(setup);
        response.user = setup.user;
      }
      return res.json({ ...response, token: generateToken(response.user) });
    }

    return res.status(401).json({ message: 'Invalid credentials. User not found.' });
  } catch (error) {
    console.error('Login failed:', error.code || error.status || 'unexpected');
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Server error during login.' });
  }
};

// 3. Update password (for first-time change or reset)
exports.updatePassword = async (req, res) => {
  try {
    const { username, newPassword } = req.body;
    const cleanUsername = username?.trim()?.toUpperCase();

    if (!cleanUsername || !newPassword) {
      return res.status(400).json({ message: 'Username and new password are required.' });
    }

    // Student/faculty/HOD password changes must use the verified first-login grant.
    const [protectedUsers] = await db.query("SELECT id FROM users WHERE UPPER(username) = ? AND role IN ('student', 'faculty', 'hod')", [cleanUsername]);
    const [protectedFaculty] = await db.query('SELECT faculty_id FROM faculty WHERE UPPER(faculty_id) = ?', [cleanUsername]);
    if (protectedUsers.length || protectedFaculty.length) {
      return res.status(403).json({ message: 'Email verification is required. Complete the first-login flow; password recovery is not yet available.' });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(newPassword, salt);

    // Try updating student user first
    const [userResult] = await db.query(
      'UPDATE users SET password_hash = ?, is_first_login = FALSE WHERE UPPER(username) = ?',
      [passwordHash, cleanUsername]
    );

    if (userResult.affectedRows > 0) {
      return res.json({ message: 'Password updated successfully.' });
    }

    // Try updating faculty user
    const [facultyResult] = await db.query(
      'UPDATE faculty SET password_hash = ?, is_first_login = FALSE WHERE UPPER(faculty_id) = ?',
      [passwordHash, cleanUsername]
    );

    if (facultyResult.affectedRows > 0) {
      return res.json({ message: 'Password updated successfully.' });
    }

    return res.status(404).json({ message: 'User not found.' });
  } catch (error) {
    console.error('Update password error:', error);
    res.status(500).json({ message: 'Failed to update password.', error: error.message });
  }
};

// 3. Get currently authenticated student profile
exports.getProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const [rows] = await db.query(
      'SELECT * FROM student_profiles WHERE user_id = ? LIMIT 1',
      [userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'Profile not found.' });
    }

    const editPermission = await getStudentProfileEditStatus(db, userId);

    res.set('Cache-Control', 'private, no-store');
    res.json({
      profile: {
        ...rows[0],
        profilePhotoUrl: require('../services/registrationImages').getProfilePhotoUrl(rows[0].profile_photo_public_id),
        studentProfileEditEnabled: editPermission.enabled,
        studentProfileEditVersion: editPermission.version,
        studentProfileEditUpdatedAt: editPermission.updatedAt,
        studentProfileEditNoticeRead: editPermission.noticeRead,
      },
    });
  } catch (error) {
    console.error('Fetch profile error:', error);
    res.status(500).json({ message: 'Failed to fetch student profile.', error: error.message });
  }
};

exports.markStudentProfileEditNoticeRead = async (req, res) => {
  try {
    if (String(req.user?.role || '').toLowerCase() !== 'student') {
      return res.status(403).json({ message: 'Only students can acknowledge profile edit notices.' });
    }
    const result = await markStudentEditNoticeRead(db, req.user.id, req.body?.version);
    return res.json(result);
  } catch (error) {
    console.error('Acknowledge student edit notice error:', error);
    return res.status(500).json({ message: 'Failed to mark notification as read.' });
  }
};

exports.updateStudentProfile = async (req, res) => {
  let connection;
  try {
    if (String(req.user?.role || '').toLowerCase() !== 'student') {
      return res.status(403).json({ message: 'Only students can update their own profile here.' });
    }
    const userId = req.user.id;
    const editPermission = await getStudentProfileEditStatus(db, userId);
    if (!editPermission.enabled) {
      return res.status(403).json({
        message: 'Profile editing is currently disabled by Super Admin.',
      });
    }

    const data = req.body || {};
    const parentContactType = data.parentContactType || 'Parents';
    if (!['Parents', 'Guardian'].includes(parentContactType)) {
      return res.status(400).json({ message: 'Select Parents or Guardian.' });
    }
    const isGuardian = parentContactType === 'Guardian';

    const fullName = typeof data.fullName === 'string' ? data.fullName.trim() : '';
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const mobileCountryCode = typeof data.mobileCountryCode === 'string' && data.mobileCountryCode.trim()
      ? data.mobileCountryCode.trim()
      : '+91';
    const mobile = typeof data.mobile === 'string' ? data.mobile.replace(/\D/g, '') : '';
    const fatherMobileCountryCode = typeof data.fatherMobileCountryCode === 'string' && data.fatherMobileCountryCode.trim()
      ? data.fatherMobileCountryCode.trim()
      : '+91';
    const fatherMobile = typeof data.fatherMobile === 'string' ? data.fatherMobile.replace(/\D/g, '') : '';
    const motherMobileCountryCode = typeof data.motherMobileCountryCode === 'string' && data.motherMobileCountryCode.trim()
      ? data.motherMobileCountryCode.trim()
      : '+91';
    const motherMobile = isGuardian
      ? ''
      : (typeof data.motherMobile === 'string' ? data.motherMobile.replace(/\D/g, '') : '');
    const pgContactCountryCode = typeof data.pgContactCountryCode === 'string' && data.pgContactCountryCode.trim()
      ? data.pgContactCountryCode.trim()
      : '+91';
    const pgContactNumber = typeof data.pgContactNumber === 'string' ? data.pgContactNumber.replace(/\D/g, '') : '';
    const abcId = typeof data.abcId === 'string' ? data.abcId.trim() : '';

    if (!fullName || !email || !mobile) {
      return res.status(400).json({ message: 'Full Name, Email Address, and Mobile Number are required.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return res.status(400).json({ message: 'Enter a valid email address.' });
    }
    const mobileError = phoneValidationError(mobile, mobileCountryCode);
    if (mobileError) return res.status(400).json({ message: mobileError });
    const fatherMobileError = phoneValidationError(fatherMobile, fatherMobileCountryCode);
    if (fatherMobileError) return res.status(400).json({ message: fatherMobileError });
    const motherMobileError = phoneValidationError(motherMobile, motherMobileCountryCode);
    if (motherMobileError) return res.status(400).json({ message: motherMobileError });
    const pgContactError = phoneValidationError(pgContactNumber, pgContactCountryCode);
    if (pgContactError) return res.status(400).json({ message: pgContactError });
    if (abcId && !/^\d{12}$/.test(abcId)) {
      return res.status(400).json({ message: 'ABC ID must be exactly 12 digits when provided.' });
    }

    const [dupUsers] = await db.query(
      'SELECT id FROM users WHERE LOWER(email) = ? AND id <> ? LIMIT 1',
      [email, userId],
    );
    if (dupUsers.length > 0) {
      return res.status(409).json({ message: 'This email address is already registered to another account.' });
    }

    const [dupMobile] = await db.query(
      `SELECT user_id FROM student_profiles
       WHERE TRIM(mobile) = ? AND COALESCE(NULLIF(TRIM(mobile_country_code), ''), '+91') = ? AND user_id <> ?
       LIMIT 1`,
      [mobile, mobileCountryCode, userId],
    );
    if (dupMobile.length > 0) {
      return res.status(409).json({ message: 'This mobile number is already registered to another student.' });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    await connection.query('UPDATE users SET email = ? WHERE id = ?', [email, userId]);
    await connection.query(
      `UPDATE student_profiles
       SET full_name = ?,
           dob = ?,
           gender = ?,
           blood_group = ?,
           place_of_stay = ?,
           religion = ?,
           caste = ?,
           category = ?,
           pg_owner_name = ?,
           pg_contact_country_code = ?,
           pg_contact_number = ?,
           pg_address = ?,
           abc_id = ?,
           student_ssid = ?,
           email = ?,
           mobile_country_code = ?,
           mobile = ?,
           state = ?,
           district = ?,
           city = ?,
           address_line1 = ?,
           pincode = ?,
           parent_contact_type = ?,
           father_name = ?,
           father_occupation = ?,
           father_mobile_country_code = ?,
           father_mobile = ?,
           mother_name = ?,
           mother_occupation = ?,
           mother_mobile_country_code = ?,
           mother_mobile = ?
       WHERE user_id = ?`,
      [
        fullName,
        data.dob || null,
        String(data.gender || '').trim(),
        String(data.bloodGroup || '').trim(),
        String(data.placeOfStay || '').trim(),
        String(data.religion || '').trim(),
        String(data.caste || '').trim(),
        String(data.category || '').trim(),
        String(data.pgOwnerName || '').trim(),
        pgContactCountryCode,
        pgContactNumber,
        String(data.pgAddress || '').trim(),
        abcId || null,
        String(data.studentSsid || '').trim(),
        email,
        mobileCountryCode,
        mobile,
        String(data.state || '').trim(),
        String(data.district || '').trim(),
        String(data.city || '').trim(),
        String(data.addressLine1 || '').trim(),
        String(data.pincode || '').trim(),
        parentContactType,
        String(data.fatherName || '').trim(),
        String(data.fatherOccupation || '').trim(),
        fatherMobileCountryCode,
        fatherMobile,
        isGuardian ? '' : String(data.motherName || '').trim(),
        isGuardian ? '' : String(data.motherOccupation || '').trim(),
        isGuardian ? '+91' : motherMobileCountryCode,
        motherMobile,
        userId,
      ],
    );

    await connection.commit();

    const [updatedRows] = await db.query(
      'SELECT * FROM student_profiles WHERE user_id = ? LIMIT 1',
      [userId],
    );
    const updatedRow = updatedRows[0];
    return res.json({
      success: true,
      message: 'Your profile has been updated successfully.',
      profile: {
        ...updatedRow,
        profilePhotoUrl: require('../services/registrationImages').getProfilePhotoUrl(updatedRow.profile_photo_public_id),
        studentProfileEditEnabled: editPermission.enabled,
        studentProfileEditVersion: editPermission.version,
        studentProfileEditUpdatedAt: editPermission.updatedAt,
        studentProfileEditNoticeRead: editPermission.noticeRead,
      },
    });
  } catch (error) {
    if (connection) await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Email or mobile number is already used by another account.' });
    }
    console.error('Update student profile error:', error);
    return res.status(500).json({ message: 'Failed to update student profile.' });
  } finally {
    if (connection) connection.release();
  }
};

// 4. Authenticated password change (from Profile Settings)
exports.changePassword = async (req, res) => {
  let connection;
  try {
    const userId = req.user?.id;
    const username = String(req.user?.username || '').trim().toUpperCase();
    const { currentPassword, newPassword, confirmPassword } = req.body || {};

    if (!userId || !username) {
      return res.status(401).json({ message: 'Authentication is required.' });
    }
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Current password and new password are required.' });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({ message: 'New password must be at least 8 characters long.' });
    }
    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      return res.status(400).json({ message: 'New password and confirm password do not match.' });
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({ message: 'New password must differ from your current password.' });
    }

    const [userRows] = await db.query(
      'SELECT id, password_hash, role FROM users WHERE id = ? LIMIT 1',
      [userId],
    );
    if (userRows.length === 0) {
      return res.status(404).json({ message: 'User account not found.' });
    }

    const isMatch = await bcrypt.compare(currentPassword, userRows[0].password_hash || '');
    if (!isMatch) {
      return res.status(400).json({ message: 'Current password is incorrect.' });
    }

    const salt = await bcrypt.genSalt(10);
    const nextHash = await bcrypt.hash(newPassword, salt);

    connection = await db.getConnection();
    await connection.beginTransaction();
    await connection.query(
      'UPDATE users SET password_hash = ?, is_first_login = FALSE WHERE id = ?',
      [nextHash, userId],
    );
    if (userRows[0].role === 'faculty' || userRows[0].role === 'hod') {
      await connection.query(
        'UPDATE faculty SET password_hash = ?, is_first_login = FALSE WHERE UPPER(faculty_id) = ?',
        [nextHash, username],
      );
    }
    await connection.commit();

    res.set('Cache-Control', 'no-store');
    return res.json({ message: 'Password updated successfully.' });
  } catch (error) {
    if (connection) await connection.rollback().catch(() => {});
    console.error('Change password error:', error);
    return res.status(500).json({ message: 'Failed to change password.' });
  } finally {
    if (connection) connection.release();
  }
};

// These tokens are opaque, purpose-limited challenges, never dashboard JWTs.
for (const [name, operation] of Object.entries({
  resendFirstLoginOtp: req => firstLogin.resend(req.body.challengeToken),
  updateFirstLoginEmail: req => firstLogin.updateEmail(req.body.challengeToken, req.body.email),
  verifyFirstLoginOtp: req => firstLogin.verify(req.body.challengeToken, req.body.otp),
  completeFirstLogin: async req => {
    const user = await firstLogin.complete(req.body.challengeToken, req.body.passwordToken, req.body.newPassword);
    if (user.role === 'hod') return hodProfiles.prepareLogin(user);
    return { user, token: generateToken(user), message: 'Password updated successfully.' };
  },
})) {
  exports[name] = async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json(await operation(req)); }
    catch (error) {
      console.error('First login failed:', error.code || error.status || 'unexpected');
      res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to complete first login. Please try again.' });
    }
  };
}
