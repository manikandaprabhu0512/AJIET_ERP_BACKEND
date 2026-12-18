const db = require('../config/db');
const { prepareExperience, calculateExperience } = require('../services/facultyExperience');
const { prepareFacultyRegistration, visibleFacultyProfile } = require('../services/facultyRegistration');
const { RegistrationImageError, uploadRegistrationImages, deleteRegistrationImages } = require('../services/registrationImages');

const facultyDepartmentCodes = new Map([
  ['Computer Science & Engineering', 'CSE'],
  ['Computer Science & Engineering (Artificial Intelligence & Machine Learning)', 'CSEAIML'],
  ['Computer Science & Engineering (IOT & Cyber Security including Blockchain Technology)', 'CSEIOT'],
  ['Artificial Intelligence & Data Science', 'AIDS'],
  ['Information Science & Engineering', 'ISE'],
  ['Electronics & Communication Engineering', 'EC'],
  ['Electronics Engineering (VLSI Design and Technology)', 'EVLSI'],
  ['Civil Engineering', 'CE'],
  ['Mechanical Engineering', 'ME'],
  ['Master of Business Administration (MBA)', 'MBA'],
  ['Master of Computer Applications (MCA)', 'MCA'],
  ['Basic Science & Humanities (Physics)', 'BSH'],
  ['Basic Science & Humanities (Chemistry)', 'BSH'],
  ['Basic Science & Humanities (Mathematics)', 'BSH'],
  ['Basic Science and Humanities (Others)', 'BH'],
]);

function parseFacultyMobile(rawMobile, rawCountryCode) {
  const raw = typeof rawMobile === 'string' ? rawMobile.trim() : '';
  const explicitCode = typeof rawCountryCode === 'string' ? rawCountryCode.trim() : '';
  const prefixedMatch = raw.match(/^(\+\d{1,4})\s+(.+)$/);
  const dialCode = explicitCode || (prefixedMatch ? prefixedMatch[1] : '+91');
  const digits = (prefixedMatch ? prefixedMatch[2] : raw).replace(/\D/g, '');
  return {
    dialCode,
    digits,
    formatted: digits ? `${dialCode} ${digits}` : '',
    variants: dialCode === '+91'
      ? [`+91${digits}`, digits]
      : [`${dialCode}${digits}`],
  };
}

function phoneValidationError(parsed) {
  if (!parsed || !parsed.digits) return 'Mobile number is required.';
  if (parsed.dialCode === '+91') {
    return /^\d{10}$/.test(parsed.digits) ? '' : 'Indian phone numbers must contain 10 digits.';
  }
  const dialDigits = parsed.dialCode.replace(/\D/g, '');
  return /^\d{6,15}$/.test(parsed.digits) && dialDigits.length + parsed.digits.length <= 15
    ? ''
    : 'Enter a valid phone number (6 to 15 digits including country code).';
}

exports.registerFaculty = async (req, res) => {
  let connection;
  let committed = false;
  const uploadedIds = [];

  try {
    const data = req.body;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return res.status(400).json({ message: 'Faculty registration data is required.' });
    }

    const facultyId = typeof data.facultyId === 'string'
      ? data.facultyId.trim().toUpperCase()
      : '';
    const email = typeof data.email === 'string'
      ? data.email.trim().toLowerCase()
      : '';
    const fullName = typeof data.fullName === 'string' ? data.fullName.trim() : '';
    const department = typeof data.department === 'string' ? data.department.trim() : '';
    const title = typeof data.title === 'string' ? data.title.trim() : '';
    const designation = typeof data.designation === 'string' ? data.designation.trim() : '';
    const password = typeof data.password === 'string' && data.password.length
      ? data.password
      : facultyId;

    if (!/^[A-Z]{2}\d{4}$/.test(facultyId)) {
      return res.status(400).json({ message: 'Faculty ID must contain 2 department letters followed by 4 digits (e.g. EC0001 or CS0001).' });
    }
    if (!fullName || !department || !designation || !email) {
      return res.status(400).json({
        message: 'Full name, email, department, and designation are required.'
      });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return res.status(400).json({ message: 'A valid email address is required.' });
    }
    const parsedMobile = parseFacultyMobile(data.mobile, data.mobileCountryCode);
    const mobileErr = phoneValidationError(parsedMobile);
    if (mobileErr) {
      return res.status(400).json({ message: mobileErr });
    }
    if (password !== facultyId && password.length < 8) {
      return res.status(400).json({ message: 'Initial password must be at least 8 characters.' });
    }

    let registrationData;
    try {
      registrationData = prepareFacultyRegistration(data);
      Object.assign(registrationData, prepareExperience({ ...data, designation }));
      Object.assign(registrationData, {
        facultyId,
        fullName,
        email,
        title,
        department,
        designation,
        mobile: parsedMobile.formatted,
      });
    } catch (error) {
      return res.status(400).json({ message: error.message });
    }

    const [departmentRows] = await db.query(
      `SELECT dept_code
       FROM departments
       WHERE LOWER(TRIM(dept_name)) = LOWER(TRIM(?))
       LIMIT 1`,
      [department]
    );
    const configuredDepartmentCode = facultyDepartmentCodes.get(department);
    if (!configuredDepartmentCode && departmentRows.length === 0) {
      return res.status(400).json({
        message: 'Select a supported department for faculty registration.'
      });
    }

    const departmentCode = departmentRows.length
      ? String(departmentRows[0].dept_code).trim().toUpperCase()
      : configuredDepartmentCode;
    // Login prefixes are separate from database department codes.
    const departmentPrefix = new Map([
      ['CSE', 'CS'], ['CSEAIML', 'AI'], ['CSEIOT', 'IC'], ['AIDS', 'AD'],
      ['ISE', 'IS'], ['EC', 'EC'], ['EVLSI', 'VL'], ['CE', 'CV'],
      ['ME', 'ME'], ['MBA', 'MB'], ['MCA', 'MC'], ['BH', 'BH'],
    ]).get(configuredDepartmentCode) || departmentCode.slice(0, 2);
    if (facultyId.slice(0, 2) !== departmentPrefix) {
      return res.status(400).json({
        message: `Faculty ID must start with ${departmentPrefix} for the selected department (e.g. ${departmentPrefix}0001).`,
      });
    }

    const [existingUsers] = await db.query(
      'SELECT UPPER(username) AS username, LOWER(email) AS email FROM users WHERE UPPER(username) = ? OR LOWER(email) = ? LIMIT 1',
      [facultyId, email],
    );
    if (existingUsers.length) {
      const matched = existingUsers[0];
      if (matched.email === email && matched.username !== facultyId) {
        return res.status(409).json({ message: 'This email address is already registered.' });
      }
      if (matched.username === facultyId) {
        return res.status(409).json({ message: 'This Faculty ID is already registered.' });
      }
      return res.status(409).json({
        message: 'A faculty account with this Faculty ID or email is already registered.'
      });
    }

    const [existingFaculty] = await db.query(
      'SELECT faculty_id, LOWER(email) AS email FROM faculty WHERE UPPER(faculty_id) = ? OR LOWER(email) = ? LIMIT 1',
      [facultyId, email],
    );
    if (existingFaculty.length) {
      if (existingFaculty[0].email === email) {
        return res.status(409).json({ message: 'This email address is already registered.' });
      }
      return res.status(409).json({ message: 'This Faculty ID is already registered.' });
    }

    const [existingMobile] = await db.query(
      `SELECT faculty_id FROM faculty
       WHERE REPLACE(REPLACE(TRIM(COALESCE(mobile, '')), ' ', ''), '-', '') IN (?)
       LIMIT 1`,
      [parsedMobile.variants],
    );
    if (existingMobile.length) {
      return res.status(409).json({
        message: 'This mobile number is already registered to another faculty account.'
      });
    }

    const passwordHash = password;
    const [photoPublicId, signaturePublicId] = await uploadRegistrationImages(req.files, 'faculty', uploadedIds);
    connection = await db.getConnection();
    await connection.beginTransaction();

    await connection.query(
      'INSERT IGNORE INTO departments (dept_code, dept_name) VALUES (?, ?)',
      [departmentCode, department],
    );

    const [userResult] = await connection.query(
      `INSERT INTO users (username, email, password_hash, role, is_first_login)
       VALUES (?, ?, ?, 'faculty', TRUE)`,
      [facultyId, email, passwordHash]
    );

    await connection.query(
      `INSERT INTO faculty (
         faculty_id, name, dept_code, designation, email, mobile,
         password_hash, is_hod, is_first_login
       ) VALUES (?, ?, ?, ?, ?, ?, ?, FALSE, TRUE)`,
      [
        facultyId,
        `${title} ${fullName}`.trim(),
        departmentCode,
        designation,
        email,
        parsedMobile.formatted,
        passwordHash
      ]
    );

    await connection.query(
      `INSERT INTO faculty_profiles (
         user_id, faculty_id, title, full_name, department, designation, registration_data,
         profile_photo_public_id, signature_public_id
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userResult.insertId,
        facultyId,
        title,
        fullName,
        department,
        designation,
        JSON.stringify(registrationData),
        photoPublicId,
        signaturePublicId
      ]
    );

    await connection.commit();
    committed = true;
    return res.status(201).json({
      message: 'Faculty registration completed successfully.',
      user: {
        id: userResult.insertId,
        username: facultyId,
        email,
        role: 'faculty',
        name: `${typeof data.title === 'string' ? data.title.trim() : ''} ${fullName}`.trim(),
        department,
        designation,
        isFirstLogin: true
      }
    });
  } catch (error) {
    if (connection && !committed) {
      await connection.rollback().catch((rollbackError) => console.error('Faculty registration rollback failed:', rollbackError.code));
    }
    if (error instanceof RegistrationImageError) {
      return res.status(error.status).json({ message: error.message });
    }
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        message: 'A faculty account with this Faculty ID or email is already registered.'
      });
    }
    console.error('Faculty registration error:', error);
    return res.status(500).json({ message: 'Unable to save faculty registration.' });
  } finally {
    if (connection) connection.release();
    if (!committed && uploadedIds.length) await deleteRegistrationImages(uploadedIds);
  }
};

exports.getFacultyProfile = async (req, res) => {
  try {
    if (req.user.role !== 'faculty') {
      return res.status(403).json({ message: 'Faculty access is required.' });
    }

    const [rows] = await db.query(
      'SELECT registration_data, profile_photo_public_id, signature_public_id FROM faculty_profiles WHERE user_id = ? LIMIT 1',
      [req.user.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Faculty profile not found.' });
    }

    const profile = typeof rows[0].registration_data === 'string'
      ? JSON.parse(rows[0].registration_data)
      : rows[0].registration_data;
    const { getProfilePhotoUrl } = require('../services/registrationImages');
    res.set('Cache-Control', 'private, no-store');
    return res.json({
      profile: {
        ...visibleFacultyProfile(calculateExperience(profile)),
        profilePhotoUrl: getProfilePhotoUrl(rows[0].profile_photo_public_id),
        signatureUrl: getProfilePhotoUrl(rows[0].signature_public_id),
      },
    });
  } catch (error) {
    console.error('Faculty profile fetch error:', error);
    return res.status(500).json({ message: 'Unable to fetch faculty profile.' });
  }
};

const todayIso = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

exports.updateFacultyProfile = async (req, res) => {
  let connection;
  let committed = false;
  const uploadedIds = [];
  const replacedPublicIds = [];

  try {
    if (req.user?.role !== 'faculty') {
      return res.status(403).json({ message: 'Faculty access is required.' });
    }

    const incoming = req.body;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      return res.status(400).json({ message: 'Profile update details are required.' });
    }

    const [rows] = await db.query(
      `SELECT faculty_id, department, title, full_name, designation, registration_data,
              profile_photo_public_id, signature_public_id
       FROM faculty_profiles
       WHERE user_id = ?
       LIMIT 1`,
      [req.user.id],
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Faculty profile not found.' });
    }

    const existingRow = rows[0];
    const existingData = typeof existingRow.registration_data === 'string'
      ? JSON.parse(existingRow.registration_data)
      : existingRow.registration_data || {};

    const lockedFacultyId = String(existingRow.faculty_id || existingData.facultyId || '').trim().toUpperCase();
    const lockedDepartment = String(existingRow.department || existingData.department || '').trim();
    const fullName = typeof incoming.fullName === 'string' ? incoming.fullName.trim() : String(existingData.fullName || existingRow.full_name || '').trim();
    const email = typeof incoming.email === 'string' ? incoming.email.trim().toLowerCase() : String(existingData.email || '').trim().toLowerCase();
    const title = typeof incoming.title === 'string' ? incoming.title.trim() : String(existingData.title || existingRow.title || '').trim();
    const designation = typeof incoming.designation === 'string' ? incoming.designation.trim() : String(existingData.designation || existingRow.designation || '').trim();

    if (!fullName || !designation || !email) {
      return res.status(400).json({ message: 'Full name, email, and designation are required.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return res.status(400).json({ message: 'A valid email address is required.' });
    }

    const experienceFields = [
      'teachingExpLecturerAsstProf', 'teachingExpAssocProf', 'teachingExpProf',
      'industryExpYears', 'researchExpYears', 'otherExpYears',
    ];
    const experienceEdited = experienceFields.some((field) => incoming[field] !== undefined);
    const mergedRaw = {
      ...existingData,
      ...incoming,
      facultyId: lockedFacultyId,
      department: lockedDepartment,
      fullName,
      email,
      title,
      designation,
      declarationAccepted: true,
      experienceAsOfDate: experienceEdited
        ? todayIso()
        : existingData.experienceAsOfDate || todayIso(),
    };

    let updatedData;
    try {
      updatedData = prepareFacultyRegistration(mergedRaw);
      Object.assign(updatedData, prepareExperience(mergedRaw));
      Object.assign(updatedData, {
        facultyId: lockedFacultyId,
        fullName,
        email,
        title,
        department: lockedDepartment,
        designation,
      });
    } catch (error) {
      return res.status(400).json({ message: error.message });
    }

    const [duplicateEmail] = await db.query(
      'SELECT id FROM users WHERE LOWER(email) = ? AND id <> ? LIMIT 1',
      [email, req.user.id],
    );
    if (duplicateEmail.length > 0) {
      return res.status(409).json({ message: 'Another account already uses this email address.' });
    }

    const rawUpdatedMobile = typeof updatedData.mobile === 'string' ? updatedData.mobile.trim() : '';
    if (rawUpdatedMobile) {
      const parsedUpdateMobile = parseFacultyMobile(rawUpdatedMobile, updatedData.mobileCountryCode);
      const updateMobileErr = phoneValidationError(parsedUpdateMobile);
      if (updateMobileErr) {
        return res.status(400).json({ message: updateMobileErr });
      }
      const [duplicateMobile] = await db.query(
        `SELECT faculty_id FROM faculty
         WHERE UPPER(faculty_id) <> ?
           AND REPLACE(REPLACE(TRIM(COALESCE(mobile, '')), ' ', ''), '-', '') IN (?)
         LIMIT 1`,
        [lockedFacultyId, parsedUpdateMobile.variants],
      );
      if (duplicateMobile.length > 0) {
        return res.status(409).json({ message: 'This mobile number is already registered to another faculty account.' });
      }
      updatedData.mobile = parsedUpdateMobile.formatted;
    }

    let nextPhotoPublicId = existingRow.profile_photo_public_id;
    let nextSignaturePublicId = existingRow.signature_public_id;

    if (req.files?.profilePhoto?.[0]) {
      const [photoId] = await uploadRegistrationImages(req.files, 'faculty', uploadedIds, { photoOnly: true });
      if (existingRow.profile_photo_public_id) replacedPublicIds.push(existingRow.profile_photo_public_id);
      nextPhotoPublicId = photoId;
      if (req.files.profilePhoto[0].originalname) {
        updatedData.photoName = req.files.profilePhoto[0].originalname;
      }
    }
    if (req.files?.signature?.[0]) {
      const [signatureId] = await uploadRegistrationImages(req.files, 'faculty', uploadedIds, { signatureOnly: true });
      if (existingRow.signature_public_id) replacedPublicIds.push(existingRow.signature_public_id);
      nextSignaturePublicId = signatureId;
      if (req.files.signature[0].originalname) {
        updatedData.signatureName = req.files.signature[0].originalname;
      }
    }

    const displayName = `${title} ${fullName}`.trim();
    const mobile = typeof updatedData.mobile === 'string' ? updatedData.mobile : '';

    connection = await db.getConnection();
    await connection.beginTransaction();

    await connection.query(
      'UPDATE users SET email = ? WHERE id = ?',
      [email, req.user.id],
    );

    await connection.query(
      `UPDATE faculty
       SET name = ?, designation = ?, email = ?, mobile = ?
       WHERE UPPER(faculty_id) = ?`,
      [displayName, designation, email, mobile, lockedFacultyId],
    );

    await connection.query(
      `UPDATE faculty_profiles
       SET title = ?, full_name = ?, designation = ?, registration_data = ?,
           profile_photo_public_id = ?, signature_public_id = ?
       WHERE user_id = ?`,
      [
        title,
        fullName,
        designation,
        JSON.stringify(updatedData),
        nextPhotoPublicId,
        nextSignaturePublicId,
        req.user.id,
      ],
    );

    await connection.commit();
    committed = true;

    if (replacedPublicIds.length > 0) {
      await deleteRegistrationImages(replacedPublicIds);
    }

    const { getProfilePhotoUrl } = require('../services/registrationImages');
    res.set('Cache-Control', 'private, no-store');
    return res.json({
      message: 'Faculty profile updated successfully.',
      profile: {
        ...visibleFacultyProfile(calculateExperience(updatedData)),
        profilePhotoUrl: getProfilePhotoUrl(nextPhotoPublicId),
        signatureUrl: getProfilePhotoUrl(nextSignaturePublicId),
      },
    });
  } catch (error) {
    if (connection && !committed) {
      await connection.rollback().catch((rollbackError) => console.error('Faculty profile update rollback failed:', rollbackError.code));
    }
    if (error instanceof RegistrationImageError) {
      return res.status(error.status).json({ message: error.message });
    }
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'This email address is already registered to another user.' });
    }
    console.error('Faculty profile update error:', error);
    return res.status(500).json({ message: 'Unable to update faculty profile.' });
  } finally {
    if (connection) connection.release();
    if (!committed && uploadedIds.length) await deleteRegistrationImages(uploadedIds);
  }
};
