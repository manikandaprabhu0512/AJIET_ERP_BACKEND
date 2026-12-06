const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { prepareExperience, calculateExperience } = require('../services/facultyExperience');
const { prepareFacultyRegistration, visibleFacultyProfile } = require('../services/facultyRegistration');
const { RegistrationImageError, uploadRegistrationImages, deleteRegistrationImages } = require('../services/registrationImages');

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
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: 'A valid email address is required.' });
    }
    if (password !== facultyId && password.length < 8) {
      return res.status(400).json({ message: 'Initial password must be at least 8 characters.' });
    }

    let registrationData;
    try {
      registrationData = prepareFacultyRegistration(data);
      Object.assign(registrationData, prepareExperience({ ...data, designation }));
      Object.assign(registrationData, { facultyId, fullName, email, title, department, designation });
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
    if (departmentRows.length === 0) {
      return res.status(400).json({
        message: 'This faculty department is not configured for HOD subject allotment.'
      });
    }

    const departmentPrefix = String(departmentRows[0].dept_code).trim().toUpperCase().slice(0, 2);
    if (facultyId.slice(0, 2) !== departmentPrefix) {
      return res.status(400).json({
        message: `Faculty ID must start with ${departmentPrefix} for the selected department (e.g. ${departmentPrefix}0001).`,
      });
    }

    const [existingUsers] = await db.query(
      'SELECT id FROM users WHERE username = ? OR email = ? LIMIT 1',
      [facultyId, email],
    );
    if (existingUsers.length) {
      return res.status(409).json({
        message: 'A faculty account with this Faculty ID or email is already registered.'
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const [photoPublicId, signaturePublicId] = await uploadRegistrationImages(req.files, 'faculty', uploadedIds);
    connection = await db.getConnection();
    await connection.beginTransaction();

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
        departmentRows[0].dept_code,
        designation,
        email,
        typeof data.mobile === 'string' ? data.mobile : '',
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
      'SELECT registration_data, profile_photo_public_id FROM faculty_profiles WHERE user_id = ? LIMIT 1',
      [req.user.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Faculty profile not found.' });
    }

    const profile = typeof rows[0].registration_data === 'string'
      ? JSON.parse(rows[0].registration_data)
      : rows[0].registration_data;
    res.set('Cache-Control', 'private, no-store');
    return res.json({ profile: { ...visibleFacultyProfile(calculateExperience(profile)), profilePhotoUrl: require('../services/registrationImages').getProfilePhotoUrl(rows[0].profile_photo_public_id) } });
  } catch (error) {
    console.error('Faculty profile fetch error:', error);
    return res.status(500).json({ message: 'Unable to fetch faculty profile.' });
  }
};
