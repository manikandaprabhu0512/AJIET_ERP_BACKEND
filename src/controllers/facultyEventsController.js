const db = require('../config/db');
const localFiles = require('../services/localFiles');
const { ensureFacultyEventsTable } = require('../services/facultyEventsSchema');

function parseIsoDayUtc(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || '').trim());
  if (!match) return null;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isFinite(ms) ? ms : null;
}

function computeTotalDays(fromDate, toDate) {
  if (!fromDate) return 0;
  if (!toDate) return 1;
  const fromMs = parseIsoDayUtc(fromDate);
  const toMs = parseIsoDayUtc(toDate);
  if (fromMs === null || toMs === null) return 1;
  const diff = Math.round((toMs - fromMs) / 86400000) + 1;
  return diff >= 1 ? diff : 1;
}

function toNonNegativeInt(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.floor(num);
}

function formatEventRow(row) {
  const fromDate = row.from_date || row.program_date || '';
  const toDate = row.to_date || '';
  const totalDays = Number(row.total_days) || computeTotalDays(fromDate, toDate) || 1;
  const displayDates = toDate && toDate !== fromDate ? `${fromDate} to ${toDate}` : fromDate;

  return {
    id: row.id,
    facultyId: row.faculty_id,
    facultyName: row.faculty_name || '',
    facultyDepartment: row.faculty_department || '',
    academicYear: row.academic_year || '2026-27',
    title: row.title,
    category: row.category || 'Others',
    role: row.coordinators || '',
    sponsor: row.organizing_department || '',
    grant: row.expenditure || 'N/A',
    dates: displayDates,
    programDate: fromDate,
    fromDate,
    toDate,
    totalDays,
    participants: Number(row.total_participants) || 0,
    resourcePersonDetails: row.resource_person_details || '',
    organizingDepartment: row.organizing_department || '',
    associatedDepartment: row.associated_department || '',
    studentCount: Number(row.student_count) || 0,
    facultyCount: Number(row.faculty_count) || 0,
    externalParticipantCount: Number(row.external_participant_count) || 0,
    poMapping: row.po_mapping || '',
    coordinators: row.coordinators || '',
    expenditure: row.expenditure || '',
    socialMediaLink: row.social_media_link || '',
    reportFileName: row.report_file_name || '',
    reportFileUrl: row.report_file_key ? localFiles.url(row.report_file_key) : '',
    status: row.status || 'Completed',
    createdAt: row.created_at,
  };
}

exports.listFacultyEvents = async (req, res) => {
  try {
    await ensureFacultyEventsTable(db);
    const role = String(req.user?.role || '').toLowerCase();
    if (!['faculty', 'hod', 'admin', 'superadmin'].includes(role)) {
      return res.status(403).json({ message: 'Faculty or HOD access is required.' });
    }

    const facultyId =
      role === 'faculty'
        ? String(req.user?.username || '').trim().toUpperCase()
        : String(req.query?.facultyId || '').trim().toUpperCase();

    let rows;
    if (facultyId) {
      [rows] = await db.query(
        `SELECT * FROM faculty_events
         WHERE UPPER(faculty_id) = ?
         ORDER BY created_at DESC, id DESC`,
        [facultyId],
      );
    } else {
      [rows] = await db.query(
        `SELECT * FROM faculty_events
         ORDER BY created_at DESC, id DESC`,
      );
    }

    res.set('Cache-Control', 'private, no-store');
    return res.json({
      success: true,
      events: rows.map(formatEventRow),
    });
  } catch (error) {
    console.error('Error listing faculty events:', error);
    return res.status(500).json({ message: 'Failed to load registered events.' });
  }
};

function parseEventPayload(body = {}) {
  const title = String(body.title || '').trim();
  const category = String(body.category || '').trim();
  const fromDate = String(body.fromDate || body.programDate || '').trim();
  const toDate = String(body.toDate || '').trim();
  const organizingDepartment = String(body.organizingDepartment || '').trim();
  const associatedDepartment = String(body.associatedDepartment || '').trim();

  if (!category) {
    throw Object.assign(new Error('Type of Event is required.'), { status: 400 });
  }
  if (!title) {
    throw Object.assign(new Error('Name of Program is required.'), { status: 400 });
  }
  if (!fromDate) {
    throw Object.assign(new Error('From Date is required.'), { status: 400 });
  }
  if (toDate) {
    const fromMs = parseIsoDayUtc(fromDate);
    const toMs = parseIsoDayUtc(toDate);
    if (fromMs !== null && toMs !== null && toMs < fromMs) {
      throw Object.assign(new Error('To Date cannot be earlier than From Date.'), { status: 400 });
    }
  }
  if (!organizingDepartment || !associatedDepartment) {
    throw Object.assign(
      new Error('Organizing Department and Associated Department are required.'),
      { status: 400 },
    );
  }

  const totalDays = computeTotalDays(fromDate, toDate);
  const studentCount = toNonNegativeInt(body.studentCount);
  const facultyCount = toNonNegativeInt(body.facultyCount);
  const externalParticipantCount = toNonNegativeInt(body.externalParticipantCount);

  return {
    academicYear: String(body.academicYear || '2026-27').trim() || '2026-27',
    category,
    title,
    programDate: fromDate,
    fromDate,
    toDate,
    totalDays,
    resourcePersonDetails: String(body.resourcePersonDetails || '').trim(),
    organizingDepartment,
    associatedDepartment,
    studentCount,
    facultyCount,
    externalParticipantCount,
    totalParticipants: studentCount + facultyCount + externalParticipantCount,
    poMapping: String(body.poMapping || '').trim(),
    coordinators: String(body.coordinators || '').trim(),
    expenditure: String(body.expenditure || '').trim(),
    socialMediaLink: String(body.socialMediaLink || '').trim(),
    status: String(body.status || 'Completed').trim() || 'Completed',
  };
}

exports.createFacultyEvent = async (req, res) => {
  try {
    if (String(req.user?.role || '').toLowerCase() !== 'faculty') {
      return res.status(403).json({ message: 'Faculty access is required.' });
    }
    await ensureFacultyEventsTable(db);

    const facultyId = String(req.user?.username || '').trim().toUpperCase();
    if (!facultyId) {
      return res.status(401).json({ message: 'Valid faculty credentials are required.' });
    }

    const payload = parseEventPayload(req.body);

    const [facultyRows] = await db.query(
      'SELECT title, full_name, department FROM faculty_profiles WHERE UPPER(faculty_id) = ? LIMIT 1',
      [facultyId],
    );
    const facultyProfile = facultyRows?.[0];
    const facultyName = facultyProfile
      ? `${facultyProfile.title || ''} ${facultyProfile.full_name || ''}`.trim()
      : String(req.user?.name || facultyId);
    const facultyDepartment = String(facultyProfile?.department || '').trim();

    let reportFileName = '';
    let reportFileKey = '';
    if (req.file) {
      reportFileKey = await localFiles.save(
        req.file.buffer,
        'faculty/events',
        req.file.mimetype,
      );
      req.localUploads?.push(reportFileKey);
      reportFileName = String(req.file.originalname || '').slice(0, 255);
    }

    const [insertResult] = await db.query(
      `INSERT INTO faculty_events (
        faculty_id,
        faculty_name,
        faculty_department,
        academic_year,
        category,
        title,
        program_date,
        from_date,
        to_date,
        total_days,
        resource_person_details,
        organizing_department,
        associated_department,
        student_count,
        faculty_count,
        external_participant_count,
        total_participants,
        po_mapping,
        coordinators,
        expenditure,
        social_media_link,
        report_file_name,
        report_file_key,
        status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        facultyId,
        facultyName,
        facultyDepartment,
        payload.academicYear,
        payload.category,
        payload.title,
        payload.programDate,
        payload.fromDate,
        payload.toDate,
        payload.totalDays,
        payload.resourcePersonDetails,
        payload.organizingDepartment,
        payload.associatedDepartment,
        payload.studentCount,
        payload.facultyCount,
        payload.externalParticipantCount,
        payload.totalParticipants,
        payload.poMapping,
        payload.coordinators,
        payload.expenditure,
        payload.socialMediaLink,
        reportFileName,
        reportFileKey,
        payload.status,
      ],
    );

    const [createdRows] = await db.query(
      'SELECT * FROM faculty_events WHERE id = ? LIMIT 1',
      [insertResult.insertId],
    );

    return res.status(201).json({
      success: true,
      message: 'Event registered successfully in institutional records!',
      event: formatEventRow(createdRows[0]),
    });
  } catch (error) {
    console.error('Error creating faculty event:', error);
    return res.status(error.status || 500).json({
      message: error.message || 'Failed to save event record.',
    });
  }
};

exports.updateFacultyEvent = async (req, res) => {
  try {
    if (String(req.user?.role || '').toLowerCase() !== 'faculty') {
      return res.status(403).json({ message: 'Faculty access is required.' });
    }
    await ensureFacultyEventsTable(db);

    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      return res.status(400).json({ message: 'Valid event ID is required.' });
    }

    const facultyId = String(req.user?.username || '').trim().toUpperCase();
    const [existingRows] = await db.query(
      'SELECT * FROM faculty_events WHERE id = ? AND UPPER(faculty_id) = ? LIMIT 1',
      [eventId, facultyId],
    );
    if (!existingRows.length) {
      return res.status(404).json({ message: 'Event record not found.' });
    }
    const existing = existingRows[0];
    const payload = parseEventPayload(req.body);

    let reportFileName = existing.report_file_name || '';
    let reportFileKey = existing.report_file_key || '';
    let keyToDelete = '';

    if (req.file) {
      const savedKey = await localFiles.save(
        req.file.buffer,
        'faculty/events',
        req.file.mimetype,
      );
      req.localUploads?.push(savedKey);
      keyToDelete = reportFileKey;
      reportFileKey = savedKey;
      reportFileName = String(req.file.originalname || '').slice(0, 255);
    } else if (String(req.body?.removeReport || '') === 'true') {
      keyToDelete = reportFileKey;
      reportFileKey = '';
      reportFileName = '';
    }

    await db.query(
      `UPDATE faculty_events
       SET academic_year = ?,
           category = ?,
           title = ?,
           program_date = ?,
           from_date = ?,
           to_date = ?,
           total_days = ?,
           resource_person_details = ?,
           organizing_department = ?,
           associated_department = ?,
           student_count = ?,
           faculty_count = ?,
           external_participant_count = ?,
           total_participants = ?,
           po_mapping = ?,
           coordinators = ?,
           expenditure = ?,
           social_media_link = ?,
           report_file_name = ?,
           report_file_key = ?,
           status = ?
       WHERE id = ? AND UPPER(faculty_id) = ?`,
      [
        payload.academicYear,
        payload.category,
        payload.title,
        payload.programDate,
        payload.fromDate,
        payload.toDate,
        payload.totalDays,
        payload.resourcePersonDetails,
        payload.organizingDepartment,
        payload.associatedDepartment,
        payload.studentCount,
        payload.facultyCount,
        payload.externalParticipantCount,
        payload.totalParticipants,
        payload.poMapping,
        payload.coordinators,
        payload.expenditure,
        payload.socialMediaLink,
        reportFileName,
        reportFileKey,
        payload.status,
        eventId,
        facultyId,
      ],
    );

    if (keyToDelete && keyToDelete !== reportFileKey) {
      await localFiles.remove(keyToDelete).catch(() => {});
    }

    const [updatedRows] = await db.query(
      'SELECT * FROM faculty_events WHERE id = ? LIMIT 1',
      [eventId],
    );

    return res.json({
      success: true,
      message: 'Event details updated successfully!',
      event: formatEventRow(updatedRows[0]),
    });
  } catch (error) {
    console.error('Error updating faculty event:', error);
    return res.status(error.status || 500).json({
      message: error.message || 'Failed to update event details.',
    });
  }
};

exports.deleteFacultyEvent = async (req, res) => {
  try {
    if (String(req.user?.role || '').toLowerCase() !== 'faculty') {
      return res.status(403).json({ message: 'Faculty access is required.' });
    }
    await ensureFacultyEventsTable(db);

    const eventId = Number(req.params.id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      return res.status(400).json({ message: 'Valid event ID is required.' });
    }

    const facultyId = String(req.user?.username || '').trim().toUpperCase();
    const [rows] = await db.query(
      'SELECT id, report_file_key FROM faculty_events WHERE id = ? AND UPPER(faculty_id) = ? LIMIT 1',
      [eventId, facultyId],
    );
    if (!rows.length) {
      return res.status(404).json({ message: 'Event record not found.' });
    }

    await db.query(
      'DELETE FROM faculty_events WHERE id = ? AND UPPER(faculty_id) = ?',
      [eventId, facultyId],
    );
    if (rows[0].report_file_key) {
      await localFiles.remove(rows[0].report_file_key).catch(() => {});
    }

    return res.json({
      success: true,
      message: 'Event record deleted.',
    });
  } catch (error) {
    console.error('Error deleting faculty event:', error);
    return res.status(500).json({ message: 'Failed to delete event record.' });
  }
};

let deptTableReady = false;

async function ensureFacultyEventDepartmentsTable() {
  if (deptTableReady) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS faculty_event_departments (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      normalized_name VARCHAR(255) NOT NULL UNIQUE,
      created_by VARCHAR(50) NOT NULL DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
  deptTableReady = true;
}

exports.listEventDepartments = async (req, res) => {
  try {
    await ensureFacultyEventDepartmentsTable();
    const role = String(req.user?.role || '').toLowerCase();
    if (!['faculty', 'hod', 'admin', 'superadmin'].includes(role)) {
      return res.status(403).json({ message: 'Faculty or HOD access is required.' });
    }
    const [rows] = await db.query(
      'SELECT name FROM faculty_event_departments ORDER BY id ASC',
    );
    res.set('Cache-Control', 'private, no-store');
    return res.json({
      success: true,
      departments: (rows || []).map((row) => row.name).filter(Boolean),
    });
  } catch (error) {
    console.error('Error listing event departments:', error);
    return res.status(500).json({ message: 'Failed to load custom departments.' });
  }
};

exports.addEventDepartment = async (req, res) => {
  try {
    if (String(req.user?.role || '').toLowerCase() !== 'faculty') {
      return res.status(403).json({ message: 'Faculty access is required.' });
    }
    await ensureFacultyEventDepartmentsTable();

    const cleanName = String(req.body?.name || '').trim().replace(/\s+/g, ' ');
    if (!cleanName || cleanName.length > 255) {
      return res.status(400).json({
        message: 'Enter a valid department or club name (1 to 255 characters).',
      });
    }
    const normalizedName = cleanName.toLowerCase();

    const [existing] = await db.query(
      'SELECT name FROM faculty_event_departments WHERE normalized_name = ? LIMIT 1',
      [normalizedName],
    );
    if (existing.length > 0) {
      return res.json({
        success: true,
        name: existing[0].name,
        alreadyExists: true,
      });
    }

    const actor = String(req.user?.username || '').trim().toUpperCase();
    await db.query(
      `INSERT INTO faculty_event_departments (name, normalized_name, created_by)
       VALUES (?, ?, ?)`,
      [cleanName, normalizedName, actor],
    );

    return res.status(201).json({
      success: true,
      name: cleanName,
      alreadyExists: false,
    });
  } catch (error) {
    console.error('Error adding event department:', error);
    return res.status(500).json({ message: 'Failed to add organizing department.' });
  }
};
