const fs = require('fs');
const path = require('path');
const db = require('../config/db');

const ASSETS_DIR = path.join(__dirname, '..', 'assets');
const TEMPLATE_FILE_MAP = {
  questionPaper: {
    baseNames: ['ia-question-paper-template', 'QP'],
    downloadLabel: 'Question_Paper',
  },
  scheme: {
    baseNames: ['ia-scheme-template', 'QP -SCHEME', 'QP - SCHEME'],
    downloadLabel: 'Scheme',
  },
  scrutiny: {
    baseNames: ['ia-scrutiny-template', 'QP - SCRUTINY', 'QP -SCRUTINY'],
    downloadLabel: 'Scrutiny',
  },
  assessment: {
    baseNames: ['ia-assessment-template', 'QP -ASSESSMENT', 'QP - ASSESSMENT'],
    downloadLabel: 'Assessment',
  },
};
const TEMPLATE_EXTENSIONS = ['.docx', '.doc', '.pdf', '.xlsx', '.xls', '.pptx', '.ppt'];
const MIME_BY_EXT = {
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
  '.pdf': 'application/pdf',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.ppt': 'application/vnd.ms-powerpoint',
};

const ALLOWED_CATEGORIES = new Set([
  'ia_question_papers',
  'vtu_question_papers',
  'materials',
]);

const MAX_FILE_DATA_CHARS = 4.5 * 1024 * 1024;
const ALLOWED_RESOURCE_DATA_URL = /^data:(image\/(?:jpeg|png|webp|gif)|application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|application\/vnd\.ms-powerpoint|application\/vnd\.openxmlformats-officedocument\.presentationml\.presentation);base64,[A-Za-z0-9+/=]+$/i;

let tableReady = false;

async function ensureSubjectResourcesTable() {
  if (tableReady) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS faculty_subject_resources (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      allocation_id VARCHAR(64) NOT NULL DEFAULT '',
      faculty_id VARCHAR(50) NOT NULL,
      subject_code VARCHAR(30) NOT NULL,
      academic_year VARCHAR(20) NOT NULL DEFAULT '',
      semester VARCHAR(20) NOT NULL DEFAULT '',
      section VARCHAR(30) NOT NULL DEFAULT '',
      category VARCHAR(40) NOT NULL,
      title VARCHAR(255) NOT NULL,
      sub_label VARCHAR(120) NOT NULL DEFAULT '',
      description TEXT,
      file_name VARCHAR(255) NOT NULL,
      mime_type VARCHAR(160) NOT NULL DEFAULT '',
      file_size INT UNSIGNED NOT NULL DEFAULT 0,
      file_data MEDIUMTEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_fsr_scope (faculty_id, subject_code, academic_year, semester, section, category)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  tableReady = true;
}

function resolveFacultyScope(req) {
  if (req.user?.role === 'faculty') {
    return String(req.user.username || '').trim().toUpperCase();
  }
  return String(
    req.query?.facultyId || req.body?.facultyId || req.user?.username || '',
  )
    .trim()
    .toUpperCase();
}

function formatResourceRow(row) {
  return {
    id: row.id,
    allocationId: row.allocation_id || '',
    facultyId: row.faculty_id,
    subjectCode: row.subject_code,
    academicYear: row.academic_year || '',
    semester: row.semester || '',
    section: row.section || '',
    category: row.category,
    title: row.title,
    subLabel: row.sub_label || '',
    description: row.description || '',
    fileName: row.file_name,
    mimeType: row.mime_type || '',
    fileSize: Number(row.file_size) || 0,
    createdAt: row.created_at,
  };
}

exports.listSubjectResources = async (req, res) => {
  try {
    await ensureSubjectResourcesTable();
    const facultyId = resolveFacultyScope(req);
    const subjectCode = String(req.query?.subjectCode || '').trim().toUpperCase();
    const category = String(req.query?.category || '').trim();
    const academicYear = String(req.query?.academicYear || '').trim();
    const semester = String(req.query?.semester || '').trim();
    const section = String(req.query?.section || '').trim();

    if (!facultyId || !subjectCode) {
      return res.status(400).json({ message: 'Faculty ID and Subject Code are required.' });
    }
    if (category && !ALLOWED_CATEGORIES.has(category)) {
      return res.status(400).json({ message: 'Invalid resource category.' });
    }

    const conditions = ['UPPER(faculty_id) = ?', 'UPPER(subject_code) = ?'];
    const params = [facultyId, subjectCode];

    if (category) {
      conditions.push('category = ?');
      params.push(category);
    }
    if (academicYear) {
      conditions.push('academic_year = ?');
      params.push(academicYear);
    }
    if (semester) {
      conditions.push('semester = ?');
      params.push(semester);
    }
    if (section) {
      conditions.push('section = ?');
      params.push(section);
    }

    const [rows] = await db.query(
      `SELECT id, allocation_id, faculty_id, subject_code, academic_year, semester, section,
              category, title, sub_label, description, file_name, mime_type, file_size, created_at
       FROM faculty_subject_resources
       WHERE ${conditions.join(' AND ')}
       ORDER BY id DESC`,
      params,
    );

    return res.json({
      success: true,
      resources: rows.map(formatResourceRow),
    });
  } catch (error) {
    console.error('Error listing subject resources:', error);
    return res.status(500).json({ message: 'Failed to load subject resources.' });
  }
};

exports.addSubjectResource = async (req, res) => {
  try {
    await ensureSubjectResourcesTable();
    const body = req.body || {};
    const facultyId = resolveFacultyScope(req);
    const allocationId = String(body.allocationId || '').trim();
    const subjectCode = String(body.subjectCode || '').trim().toUpperCase();
    const academicYear = String(body.academicYear || '').trim();
    const semester = String(body.semester || '').trim();
    const section = String(body.section || '').trim();
    const category = String(body.category || '').trim();
    const title = String(body.title || '').trim();
    const subLabel = String(body.subLabel || '').trim();
    const description = String(body.description || '').trim();
    const fileName = String(body.fileName || '').trim();
    const fileSize = Math.max(0, parseInt(body.fileSize, 10) || 0);
    const fileData = typeof body.fileData === 'string' ? body.fileData.trim() : '';

    if (!facultyId || !subjectCode) {
      return res.status(400).json({ message: 'Faculty ID and Subject Code are required.' });
    }
    if (!ALLOWED_CATEGORIES.has(category)) {
      return res.status(400).json({ message: 'Invalid resource category.' });
    }
    if (!title) {
      return res.status(400).json({ message: 'Resource title is required.' });
    }
    if (!fileName || !fileData) {
      return res.status(400).json({ message: 'Please attach a document or image file.' });
    }
    if (fileData.length > MAX_FILE_DATA_CHARS) {
      return res.status(400).json({ message: 'Uploaded file exceeds the 3 MB limit.' });
    }
    const dataMatch = ALLOWED_RESOURCE_DATA_URL.exec(fileData);
    if (!dataMatch) {
      return res.status(400).json({
        message: 'Unsupported file format. Upload PDF, Word, PowerPoint, or JPEG/PNG/WebP image.',
      });
    }

    const mimeType = dataMatch[1];
    if (category === 'ia_question_papers') {
      if (!/\.docx$/i.test(fileName) || mimeType !== 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
        return res.status(400).json({message:'Upload the completed IA document in DOCX format.'});
      }
      try { require('../services/cisDocx').validateDocx(Buffer.from(fileData.split(',')[1], 'base64')); }
      catch (error) { return res.status(400).json({message:error.message}); }
    }

    const [insertResult] = await db.query(
      `INSERT INTO faculty_subject_resources (
        allocation_id, faculty_id, subject_code, academic_year, semester, section,
        category, title, sub_label, description, file_name, mime_type, file_size, file_data
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        allocationId,
        facultyId,
        subjectCode,
        academicYear,
        semester,
        section,
        category,
        title,
        subLabel,
        description,
        fileName,
        mimeType,
        fileSize,
        fileData,
      ],
    );

    const [rows] = await db.query(
      `SELECT id, allocation_id, faculty_id, subject_code, academic_year, semester, section,
              category, title, sub_label, description, file_name, mime_type, file_size, created_at
       FROM faculty_subject_resources
       WHERE id = ?`,
      [insertResult.insertId],
    );

    return res.status(201).json({
      success: true,
      message: 'Resource uploaded successfully.',
      resource: formatResourceRow(rows[0]),
    });
  } catch (error) {
    console.error('Error saving subject resource:', error);
    return res.status(500).json({ message: 'Failed to save uploaded resource.' });
  }
};

exports.getSubjectResourceFile = async (req, res) => {
  try {
    await ensureSubjectResourcesTable();
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'Invalid resource ID.' });
    }

    const [rows] = await db.query(
      `SELECT faculty_id, file_name, mime_type, file_data
       FROM faculty_subject_resources
       WHERE id = ?
       LIMIT 1`,
      [id],
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Resource not found.' });
    }

    const row = rows[0];
    if (
      req.user?.role === 'faculty' &&
      String(row.faculty_id || '').trim().toUpperCase() !== String(req.user.username || '').trim().toUpperCase()
    ) {
      return res.status(403).json({ message: 'Access denied for this resource.' });
    }

    return res.json({
      success: true,
      fileName: row.file_name,
      mimeType: row.mime_type || '',
      fileData: row.file_data || '',
    });
  } catch (error) {
    console.error('Error loading subject resource file:', error);
    return res.status(500).json({ message: 'Failed to load resource file.' });
  }
};

exports.deleteSubjectResource = async (req, res) => {
  try {
    await ensureSubjectResourcesTable();
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'Invalid resource ID.' });
    }

    const [rows] = await db.query(
      'SELECT faculty_id FROM faculty_subject_resources WHERE id = ? LIMIT 1',
      [id],
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Resource not found.' });
    }
    if (
      req.user?.role === 'faculty' &&
      String(rows[0].faculty_id || '').trim().toUpperCase() !== String(req.user.username || '').trim().toUpperCase()
    ) {
      return res.status(403).json({ message: 'Access denied for deleting this resource.' });
    }

    await db.query('DELETE FROM faculty_subject_resources WHERE id = ?', [id]);
    return res.json({ success: true, message: 'Resource removed.' });
  } catch (error) {
    console.error('Error deleting subject resource:', error);
    return res.status(500).json({ message: 'Failed to delete resource.' });
  }
};

function findTemplateFile(baseNames) {
  if (!fs.existsSync(ASSETS_DIR)) return null;
  const files = fs.readdirSync(ASSETS_DIR);
  for (const baseName of baseNames) {
    for (const ext of TEMPLATE_EXTENSIONS) {
      const targetLower = `${baseName}${ext}`.toLowerCase();
      const matched = files.find((name) => name.toLowerCase() === targetLower);
      if (matched) {
        return {
          fullPath: path.join(ASSETS_DIR, matched),
          ext,
          fileName: matched,
        };
      }
    }
  }
  return null;
}

exports.downloadResourceTemplate = async (req, res) => {
  try {
    const templateKey = String(req.params.templateKey || '').trim();
    const entry = TEMPLATE_FILE_MAP[templateKey];
    if (!entry) {
      return res.status(400).json({ message: 'Unknown template type requested.' });
    }

    const found = findTemplateFile(entry.baseNames);
    if (!found) {
      return res.status(404).json({
        message: `Template file not found. Place "${entry.baseNames[0]}.docx" in backend/src/assets/.`,
      });
    }

    const subjectCode = String(req.query?.subjectCode || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '');
    const iaType = String(req.query?.iaType || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '');

    const parts = [subjectCode, iaType, entry.downloadLabel, 'Format'].filter(Boolean);
    const downloadName = `${parts.join('_')}${found.ext}`;
    const mime = MIME_BY_EXT[found.ext] || 'application/octet-stream';

    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(found.fullPath);
  } catch (error) {
    console.error('Error serving subject resource template:', error);
    return res.status(500).json({ message: 'Failed to download template format.' });
  }
};
