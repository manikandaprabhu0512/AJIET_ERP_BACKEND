const db = require('../config/db');
const { getStudentBranchValues } = require('../services/departmentScope');
const { withCertificateUrl } = require('../services/activityCertificates');
const { facultyEventActivity, studentActivity } = require('../services/hodActivities');
const { ensureFacultyEventsTable } = require('../services/facultyEventsSchema');

const textEqual = (a, b) => `CONVERT(${a} USING utf8mb4) COLLATE utf8mb4_unicode_ci = CONVERT(${b} USING utf8mb4) COLLATE utf8mb4_unicode_ci`;

async function department(req, res) {
  if (req.user?.role !== 'hod') { res.status(403).json({ message: 'HOD access is required.' }); return null; }
  const [[hod]] = await db.query(`SELECT f.dept_code, d.dept_name FROM faculty f JOIN departments d ON d.dept_code = f.dept_code
    WHERE UPPER(f.faculty_id) = ? AND f.is_hod = TRUE LIMIT 1`, [String(req.user.username || req.user.id || '').trim().toUpperCase()]);
  if (!hod) { res.status(403).json({ message: 'The signed-in HOD department could not be verified.' }); return null; }
  return hod;
}

function parseFilters(query) {
  const page = Number(query.page || 1), perPage = Number(query.perPage || 10);
  if (!Number.isInteger(page) || page < 1 || ![10, 25, 50, 100].includes(perPage)) throw new Error('Select a valid page and page size.');
  const filters = Object.fromEntries(['academicYear', 'semester', 'section', 'category', 'search'].map((key) => [key, String(query[key] || '').trim()]));
  if (filters.semester && !/^[1-8]$/.test(filters.semester)) throw new Error('Select semester 1-8.');
  if (filters.academicYear && !/^20\d{2}-\d{2}$/.test(filters.academicYear)) throw new Error('Select a valid academic year.');
  if (filters.section.length > 30 || filters.category.length > 80 || filters.search.length > 100) throw new Error('A filter exceeds its maximum length.');
  return { ...filters, page, perPage };
}

async function fetchPage(from, where, params, select, filters) {
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total ${from} WHERE ${where.join(' AND ')}`, params);
  const totalPages = Math.ceil(Number(total) / filters.perPage);
  const page = Math.min(filters.page, totalPages || 1);
  const [rows] = await db.query(`SELECT ${select} ${from} WHERE ${where.join(' AND ')} ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`, [...params, filters.perPage, (page - 1) * filters.perPage]);
  return { rows, pagination: { page, perPage: filters.perPage, total: Number(total), totalPages } };
}

exports.getStudentActivities = async (req, res) => {
  try {
    const hod = await department(req, res);
    if (!hod) return;
    let filters;
    try { filters = parseFilters(req.query); } catch (error) { return res.status(400).json({ message: error.message }); }
    const from = `FROM student_extracurricular_activities a JOIN student_profiles sp ON ${textEqual('sp.usn', 'a.usn')}`;
    const branches = getStudentBranchValues(hod.dept_code, hod.dept_name);
    const [options] = await db.query(`SELECT DISTINCT a.semester, a.category, sp.academic_year, sp.section ${from} WHERE UPPER(TRIM(sp.branch)) IN (?)`, [branches]);
    const where = ['UPPER(TRIM(sp.branch)) IN (?)'];
    const params = [branches];
    for (const [key, column] of Object.entries({ academicYear: 'sp.academic_year', semester: 'a.semester', section: 'sp.section', category: 'a.category' })) {
      if (filters[key]) { where.push(`${column} = ?`); params.push(filters[key]); }
    }
    if (filters.search) { where.push('(UPPER(a.usn) LIKE ? OR UPPER(sp.full_name) LIKE ?)'); params.push(`%${filters.search.toUpperCase()}%`, `%${filters.search.toUpperCase()}%`); }
    const result = await fetchPage(from, where, params,
      `a.id, a.usn, a.semester, a.category, a.other_category_title, a.title, a.organizer, a.event_date, a.created_at,
       sp.full_name AS student_name, sp.academic_year, sp.section, (a.certificate_url IS NOT NULL AND a.certificate_url <> '') AS has_certificate`, filters);
    const unique = (key) => [...new Set(options.map((row) => row[key]).filter((value) => value != null && value !== ''))].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
    res.set('Cache-Control', 'private, no-store');
    return res.json({ records: result.rows.map(studentActivity), pagination: result.pagination,
      options: { academicYears: unique('academic_year').reverse(), semesters: unique('semester'), sections: unique('section'), categories: unique('category') } });
  } catch (error) {
    console.error('HOD student activities failed:', error.code || error.message);
    return res.status(500).json({ message: 'Unable to load student activities.' });
  }
};

exports.getFacultyActivities = async (req, res) => {
  try {
    const hod = await department(req, res);
    if (!hod) return;
    let filters;
    try { filters = parseFilters(req.query); } catch (error) { return res.status(400).json({ message: error.message }); }

    await ensureFacultyEventsTable(db);

    const from = `FROM faculty_events a JOIN faculty f ON ${textEqual('f.faculty_id', 'a.faculty_id')}`;
    const [optionsRows] = await db.query(
      `SELECT DISTINCT a.academic_year, a.category ${from} WHERE f.dept_code = ?`,
      [hod.dept_code],
    );

    const where = ['f.dept_code = ?'];
    const params = [hod.dept_code];
    if (filters.category) {
      where.push('a.category = ?');
      params.push(filters.category);
    }
    if (filters.academicYear) {
      where.push('a.academic_year = ?');
      params.push(filters.academicYear);
    }
    if (filters.search) {
      where.push('(UPPER(a.faculty_id) LIKE ? OR UPPER(COALESCE(f.name, a.faculty_name)) LIKE ? OR UPPER(a.title) LIKE ?)');
      const term = `%${filters.search.toUpperCase()}%`;
      params.push(term, term, term);
    }

    const result = await fetchPage(
      from,
      where,
      params,
      `a.*, COALESCE(NULLIF(TRIM(a.faculty_name), ''), f.name) AS owner_name`,
      filters,
    );

    const academicYears = [...new Set((optionsRows || []).map((row) => row.academic_year).filter(Boolean))]
      .sort((a, b) => String(b).localeCompare(String(a)));
    const categories = [...new Set((optionsRows || []).map((row) => row.category).filter(Boolean))]
      .sort((a, b) => String(a).localeCompare(String(b)));

    res.set('Cache-Control', 'private, no-store');
    return res.json({
      records: result.rows.map(facultyEventActivity),
      pagination: result.pagination,
      options: { academicYears, categories },
    });
  } catch (error) {
    console.error('HOD faculty activities failed:', error.code || error.message);
    return res.status(500).json({ message: 'Unable to load faculty activities.' });
  }
};

exports.getStudentCertificate = async (req, res) => {
  try {
    const hod = await department(req, res);
    if (!hod) return;
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: 'Select a valid activity.' });
    const [[row]] = await db.query(`SELECT a.certificate_url FROM student_extracurricular_activities a
      JOIN student_profiles sp ON ${textEqual('sp.usn', 'a.usn')} WHERE a.id = ? AND UPPER(TRIM(sp.branch)) IN (?) LIMIT 1`,
    [id, getStudentBranchValues(hod.dept_code, hod.dept_name)]);
    if (!row?.certificate_url) return res.status(404).json({ message: 'Certificate not found in your department.' });
    const withCert = withCertificateUrl(row);
    const url = withCert.certificate_url;
    if (!url || !/^https?:\/\//i.test(url) && !/^data:(image\/(png|jpeg|webp)|application\/pdf);base64,/i.test(url)) return res.status(404).json({ message: 'Certificate is unavailable.' });
    const isPdf = Boolean(withCert.certificate_is_pdf || /\.pdf$/i.test(row.certificate_url) || /^data:application\/pdf;/i.test(url));
    res.set('Cache-Control', 'private, no-store');
    return res.json({ url, isPdf });
  } catch (error) {
    console.error('HOD certificate view failed:', error.code || error.message);
    return res.status(500).json({ message: 'Unable to load certificate.' });
  }
};
