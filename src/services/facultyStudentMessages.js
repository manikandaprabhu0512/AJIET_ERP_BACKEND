const { createHash } = require('node:crypto');
const { getStudentBranchValues } = require('./departmentScope');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const toIso = value => value instanceof Date ? value.toISOString() : value;
const present = message => ({ ...message, sent_at: toIso(message.sent_at) });

function messageInput(input) {
  const allocationId = Number(input?.allocationId);
  if (!Number.isSafeInteger(allocationId) || allocationId <= 0) throw fail('Select an allotted subject and class.');
  const subject = typeof input.subject === 'string' ? input.subject.trim() : '';
  const body = typeof input.body === 'string' ? input.body.trim() : '';
  if (subject.length > 160 || !body || body.length > 4000) throw fail('Use a title up to 160 characters and a message between 1 and 4,000 characters.');
  if (!['all', 'selected'].includes(input.recipientMode)) throw fail('Choose the entire class or selected students.');
  if (typeof input.requestId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(input.requestId)) throw fail('A valid message request ID is required.');
  const supplied = input.recipients ?? [];
  if (!Array.isArray(supplied) || supplied.length > 5000 || supplied.some(usn => typeof usn !== 'string' || !/^[A-Z0-9]{3,20}$/i.test(usn.trim()))) throw fail('Select valid students from the class roster.');
  const recipients = [...new Set(supplied.map(usn => usn.trim().toUpperCase()))].sort();
  if (input.recipientMode === 'selected' && !recipients.length) throw fail('Select at least one student.');
  if (input.recipientMode === 'all' && recipients.length) throw fail('Entire-class delivery uses the registered class roster.');
  const data = { allocationId, subject, body, recipientMode: input.recipientMode, recipients };
  return { ...data, requestId: input.requestId.toLowerCase(), contentHash: createHash('sha256').update(JSON.stringify(data)).digest('hex') };
}

function createFacultyStudentMessages(db) {
  const allocationSql = `SELECT csa.id, csa.faculty_id, csa.dept_code, csa.academic_year, csa.section,
    cs.subject_code, cs.subject_name, cs.semester, d.dept_name
    FROM curriculum_subject_allotments csa
    JOIN curriculum_subjects cs ON cs.id = csa.curriculum_subject_id AND cs.dept_code = csa.dept_code
    JOIN departments d ON d.dept_code = csa.dept_code`;
  async function allocation(executor, facultyId, id, lock = false) {
    const [[row]] = await executor.query(`${allocationSql} WHERE csa.id = ? AND UPPER(csa.faculty_id) = ?${lock ? ' FOR UPDATE' : ''}`, [id, facultyId]);
    if (!row) throw fail('This subject and class are not allotted to you.', 403);
    return row;
  }
  async function roster(executor, assigned, lock = false) {
    const branches = getStudentBranchValues(assigned.dept_code, assigned.dept_name);
    const [students] = await executor.query(`SELECT sp.user_id, UPPER(sp.usn) AS usn, sp.full_name AS name
      FROM student_profiles sp JOIN users u ON u.id = sp.user_id AND u.role = 'student'
      WHERE CAST(REPLACE(LOWER(TRIM(sp.current_semester)), 'semester', '') AS UNSIGNED) = ?
        AND sp.academic_year = ? AND UPPER(TRIM(sp.section)) = UPPER(TRIM(?))
        AND CONVERT(UPPER(TRIM(sp.branch)) USING utf8mb4) COLLATE utf8mb4_unicode_ci
          IN (${branches.map(() => 'CONVERT(? USING utf8mb4) COLLATE utf8mb4_unicode_ci').join(',')})
      ORDER BY sp.usn${lock ? ' FOR UPDATE' : ''}`, [assigned.semester, assigned.academic_year, assigned.section, ...branches]);
    return students;
  }
  async function author(executor, facultyId) {
    const [[profile]] = await executor.query(`SELECT CONCAT_WS(' ', NULLIF(fp.title, ''), fp.full_name) AS name
      FROM faculty_profiles fp JOIN users u ON u.id = fp.user_id AND u.role = 'faculty'
      WHERE UPPER(u.username) = ? AND UPPER(fp.faculty_id) = ? LIMIT 1`, [facultyId, facultyId]);
    if (profile?.name) return profile.name;
    const [[legacy]] = await executor.query('SELECT name FROM faculty WHERE UPPER(faculty_id) = ? AND is_hod = FALSE LIMIT 1', [facultyId]);
    if (!legacy) throw fail('Your faculty profile could not be verified.', 403);
    return legacy.name;
  }
  return {
    async classes(facultyId) {
      const [rows] = await db.query(`${allocationSql} WHERE UPPER(csa.faculty_id) = ? ORDER BY csa.academic_year DESC, cs.semester, csa.section, cs.subject_code`, [facultyId]);
      return rows;
    },
    async students(facultyId, allocationId) { return roster(db, await allocation(db, facultyId, allocationId)); },
    async send(facultyId, input) {
      const data = messageInput(input);
      const connection = await db.getConnection();
      try {
        await connection.beginTransaction();
        // Lock the allocation so revocation cannot race recipient creation.
        const assigned = await allocation(connection, facultyId, data.allocationId, true);
        const [[existing]] = await connection.query('SELECT id, content_hash, recipient_count FROM faculty_student_messages WHERE faculty_id = ? AND request_id = ? FOR UPDATE', [facultyId, data.requestId]);
        if (existing) {
          if (existing.content_hash !== data.contentHash) throw fail('This request ID was already used for a different message.', 409);
          await connection.commit();
          return { id: existing.id, recipientCount: existing.recipient_count, duplicate: true };
        }
        const eligible = await roster(connection, assigned, true);
        const chosen = data.recipientMode === 'all' ? eligible : eligible.filter(student => data.recipients.includes(student.usn));
        if (data.recipientMode === 'selected' && chosen.length !== data.recipients.length) throw fail('One or more selected students are no longer in this allotted class. Refresh the roster and try again.', 403);
        if (!chosen.length) throw fail('There are no registered students in this allotted class.');
        const name = await author(connection, facultyId);
        const [result] = await connection.query(`INSERT INTO faculty_student_messages
          (faculty_id, faculty_name, allocation_id, department, subject_code, subject_name, semester, section, academic_year, subject, body, recipient_mode, recipient_count, request_id, content_hash, sent_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))`,
        [facultyId, name, assigned.id, assigned.dept_name, assigned.subject_code, assigned.subject_name, assigned.semester, assigned.section, assigned.academic_year, data.subject, data.body, data.recipientMode, chosen.length, data.requestId, data.contentHash]);
        await connection.query('INSERT INTO faculty_student_message_recipients (message_id, student_user_id, usn, student_name) VALUES ?', [chosen.map(student => [result.insertId, student.user_id, student.usn, student.name])]);
        await connection.commit();
        return { id: result.insertId, recipientCount: chosen.length, duplicate: false };
      } catch (error) { await connection.rollback(); throw error; }
      finally { connection.release(); }
    },
    async sent(facultyId) {
      const [messages] = await db.query(`SELECT m.*, DATE_FORMAT(m.sent_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS sent_at, (SELECT COUNT(*) FROM faculty_student_message_recipients r WHERE r.message_id = m.id AND r.read_at IS NOT NULL) AS read_count
        FROM faculty_student_messages m WHERE m.faculty_id = ? ORDER BY m.sent_at DESC, m.id DESC`, [facultyId]);
      const [recipients] = await db.query(`SELECT r.message_id, r.usn, r.student_name AS name FROM faculty_student_message_recipients r
        JOIN faculty_student_messages m ON m.id = r.message_id WHERE m.faculty_id = ? ORDER BY r.usn`, [facultyId]);
      const byMessage = new Map();
      for (const row of recipients) {
        if (!byMessage.has(row.message_id)) byMessage.set(row.message_id, []);
        byMessage.get(row.message_id).push({ usn: row.usn, name: row.name });
      }
      return messages.map(({ request_id, content_hash, ...message }) => ({ ...present(message), recipients: byMessage.get(message.id) || [] }));
    },
    async inbox(studentId) {
      const [rows] = await db.query(`SELECT m.id, m.faculty_id, m.faculty_name, m.department, m.subject_code, m.subject_name,
        m.semester, m.section, m.academic_year, m.subject, m.body, DATE_FORMAT(m.sent_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS sent_at, (r.read_at IS NOT NULL) AS is_read
        FROM faculty_student_message_recipients r JOIN faculty_student_messages m ON m.id = r.message_id
        WHERE r.student_user_id = ? ORDER BY m.sent_at DESC, m.id DESC`, [studentId]);
      return rows.map(present);
    },
    async read(studentId, messageId) {
      const [result] = await db.query('UPDATE faculty_student_message_recipients SET read_at = COALESCE(read_at, UTC_TIMESTAMP(3)) WHERE message_id = ? AND student_user_id = ?', [messageId, studentId]);
      if (!result.affectedRows) {
        const [[owned]] = await db.query('SELECT message_id FROM faculty_student_message_recipients WHERE message_id = ? AND student_user_id = ?', [messageId, studentId]);
        if (!owned) throw fail('Notification not found.', 404);
      }
    },
  };
}

module.exports = { createFacultyStudentMessages, messageInput };
