const db = require('../config/db');
const { RegistrationImageError } = require('../services/registrationImages');
const { uploadTimetable, timetableUrl, deleteTimetable } = require('../services/timetableFiles');

function validSelection(academicYear, semester) {
  const match = typeof academicYear === 'string' && academicYear.match(/^(20\d{2})-(\d{2})$/);
  return match && (Number(match[1]) + 1) % 100 === Number(match[2]) && ['Odd', 'Even'].includes(semester);
}

let timetableTablePromise;
async function ensureTimetableTable() {
  if (!timetableTablePromise) {
    timetableTablePromise = (async () => {
      try {
        await db.query(`
          CREATE TABLE IF NOT EXISTS faculty_timetables (
            user_id INT NOT NULL,
            academic_year VARCHAR(7) NOT NULL,
            semester ENUM('Odd', 'Even') NOT NULL,
            public_id VARCHAR(255) NOT NULL,
            resource_type ENUM('image', 'raw') NOT NULL,
            file_name VARCHAR(255) NOT NULL,
            mime_type VARCHAR(100) NOT NULL,
            file_size INT UNSIGNED NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, academic_year, semester),
            CONSTRAINT fk_faculty_timetable_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
      } catch (error) {
        if (error?.code === 'ER_FK_INCOMPATIBLE_COLUMNS' || error?.code === 'ER_CANT_CREATE_TABLE') {
          await db.query(`
            CREATE TABLE IF NOT EXISTS faculty_timetables (
              user_id INT NOT NULL,
              academic_year VARCHAR(7) NOT NULL,
              semester ENUM('Odd', 'Even') NOT NULL,
              public_id VARCHAR(255) NOT NULL,
              resource_type ENUM('image', 'raw') NOT NULL,
              file_name VARCHAR(255) NOT NULL,
              mime_type VARCHAR(100) NOT NULL,
              file_size INT UNSIGNED NOT NULL,
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
              PRIMARY KEY (user_id, academic_year, semester),
              INDEX idx_faculty_timetable_user (user_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
          `);
        } else {
          throw error;
        }
      }
    })().catch((error) => {
      timetableTablePromise = null;
      throw error;
    });
  }
  await timetableTablePromise;
}

const assetFor = (row) => ({ publicId: row.public_id, resourceType: row.resource_type });
const recordFor = (row) => ({
  academicYear: row.academic_year, semester: row.semester, fileName: row.file_name,
  mimeType: row.mime_type,
  uploadedAt: row.updated_at, url: timetableUrl(assetFor(row)), submitted: true,
});

exports.getTimetable = async (req, res) => {
  const { academicYear, semester } = req.query;
  if (!validSelection(academicYear, semester)) return res.status(400).json({ message: 'Select a valid academic year and Odd/Even semester.' });
  const fetchRow = () => db.query(
    'SELECT * FROM faculty_timetables WHERE user_id = ? AND academic_year = ? AND semester = ?',
    [req.user.id, academicYear, semester],
  );
  try {
    let [[row]] = await fetchRow().catch(async (error) => {
      if (error?.code !== 'ER_NO_SUCH_TABLE') throw error;
      await ensureTimetableTable();
      return fetchRow();
    });
    res.set('Cache-Control', 'private, no-store');
    return res.json({ timetable: row ? recordFor(row) : null });
  } catch (error) {
    console.error('Timetable fetch failed:', error.code || error.message);
    return res.status(error instanceof RegistrationImageError ? error.status : 500).json({ message: 'Unable to load timetable. Please try again.' });
  }
};

exports.saveTimetable = async (req, res) => {
  const { academicYear, semester } = req.body;
  if (!validSelection(academicYear, semester)) return res.status(400).json({ message: 'Select a valid academic year and Odd/Even semester.' });
  let uploaded, connection, committed = false;
  try {
    uploaded = await uploadTimetable(req.file, req.user.id);
    const runSaveTransaction = async () => {
      connection = await db.getConnection();
      await connection.beginTransaction();
      // Serialize replacements for this account so concurrent submissions do not orphan files.
      const [[owner]] = await connection.query("SELECT id FROM users WHERE id = ? AND role = 'faculty' FOR UPDATE", [req.user.id]);
      if (!owner) throw new RegistrationImageError(403, 'Faculty account not found.');
      const key = [req.user.id, academicYear, semester];
      const [[previous]] = await connection.query('SELECT * FROM faculty_timetables WHERE user_id = ? AND academic_year = ? AND semester = ?', key);
      const fileName = req.file.originalname.split(/[\\/]/).pop().slice(0, 255);
      await connection.query(`INSERT INTO faculty_timetables
        (user_id, academic_year, semester, public_id, resource_type, file_name, mime_type, file_size)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE public_id = VALUES(public_id), resource_type = VALUES(resource_type),
        file_name = VALUES(file_name), mime_type = VALUES(mime_type), file_size = VALUES(file_size), updated_at = CURRENT_TIMESTAMP`,
      [...key, uploaded.publicId, uploaded.resourceType, fileName, req.file.mimetype, req.file.buffer.length]);
      const [[saved]] = await connection.query('SELECT * FROM faculty_timetables WHERE user_id = ? AND academic_year = ? AND semester = ?', key);
      const timetable = recordFor(saved);
      await connection.commit();
      committed = true;
      return { previous, timetable };
    };

    let outcome;
    try {
      outcome = await runSaveTransaction();
    } catch (error) {
      if (error?.code !== 'ER_NO_SUCH_TABLE') throw error;
      if (connection) {
        await connection.rollback().catch(() => {});
        connection.release();
        connection = null;
      }
      await ensureTimetableTable();
      outcome = await runSaveTransaction();
    }

    const { previous, timetable } = outcome;
    if (previous) await deleteTimetable(assetFor(previous)).catch(() => console.warn('Old timetable cleanup failed; saved timetable is intact.'));
    res.set('Cache-Control', 'private, no-store');
    return res.status(201).json({ message: 'Timetable uploaded successfully.', timetable });
  } catch (error) {
    if (connection && !committed) await connection.rollback().catch(() => {});
    console.error('Timetable save failed:', error.code || error.message);
    return res.status(error instanceof RegistrationImageError ? error.status : 500).json({ message: error instanceof RegistrationImageError ? error.message : 'Unable to save timetable. Please try again.' });
  } finally {
    if (connection) connection.release();
    if (uploaded && !committed) await deleteTimetable(uploaded).catch(() => console.warn('Uncommitted timetable cleanup failed.'));
  }
};
