const { createHash } = require('node:crypto');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const parsed = value => typeof value === 'string' ? JSON.parse(value) : value;
const locked = status => ['Submitted', 'Pending', 'Approved'].includes(status);

function createLessonPlanApprovals(db, storage) {
  let ready;
  function ensure() {
    if (!ready) ready = db.query(`CREATE TABLE IF NOT EXISTS lesson_plan_approvals (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, plan_key CHAR(64) NOT NULL UNIQUE,
      faculty_id VARCHAR(50) NOT NULL, dept_code VARCHAR(30) NOT NULL,
      subject_code VARCHAR(30) NOT NULL, academic_year VARCHAR(20) NOT NULL,
      semester TINYINT UNSIGNED NOT NULL, section VARCHAR(30) NOT NULL, session_type VARCHAR(20) NOT NULL,
      revision INT UNSIGNED NOT NULL DEFAULT 0, status VARCHAR(20) NOT NULL DEFAULT 'Draft',
      plan_json LONGTEXT NULL, remarks VARCHAR(2000) NOT NULL DEFAULT '',
      reviewed_by VARCHAR(50) NULL, reviewed_at DATETIME NULL, submitted_at DATETIME NULL,
      INDEX idx_lesson_approval_department (dept_code, status, submitted_at)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`).then(() => db.query(`CREATE TABLE IF NOT EXISTS lesson_plan_notifications (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, faculty_id VARCHAR(50) NOT NULL,
      approval_id BIGINT UNSIGNED NOT NULL, revision INT UNSIGNED NOT NULL, decision VARCHAR(20) NOT NULL,
      context_json LONGTEXT NOT NULL, remarks VARCHAR(2000) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, read_at DATETIME NULL,
      UNIQUE KEY uq_lesson_decision (approval_id, revision, faculty_id),
      INDEX idx_lesson_notification_owner (faculty_id, read_at, id)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)).catch(error => { ready = undefined; throw error; });
    return ready;
  }
  async function scope(facultyId, input) {
    const criteria = { subjectCode: String(input.subjectCode ?? input.subject_code ?? '').trim(), semester: Number(input.semester), section: String(input.section || '').trim(), academicYear: String(input.academicYear ?? input.academic_year ?? '').trim(), sessionType: input.sessionType ?? input.session_type ?? 'Theory' };
    if (!criteria.subjectCode || !Number.isInteger(criteria.semester) || !criteria.section || !criteria.academicYear || !['Theory', 'Lab'].includes(criteria.sessionType)) throw fail('Select an allotted subject, class and session type.');
    const [[assigned]] = await db.query(`SELECT csa.dept_code, cs.subject_name FROM curriculum_subject_allotments csa JOIN curriculum_subjects cs ON cs.id = csa.curriculum_subject_id AND cs.dept_code = csa.dept_code
      WHERE UPPER(csa.faculty_id) = ? AND cs.subject_code = ? AND cs.semester = ? AND csa.section = ? AND csa.academic_year = ?`, [facultyId, criteria.subjectCode, criteria.semester, criteria.section, criteria.academicYear]);
    if (!assigned) throw fail('This subject and class are not allotted to you.', 403);
    const key = createHash('sha256').update(JSON.stringify([facultyId, ...Object.values(criteria)])).digest('hex');
    return { key, facultyId, ...criteria, ...assigned };
  }
  function present(row) {
    if (!row?.plan_json) return null;
    return { ...parsed(row.plan_json), hodStatus: row.status, hodRemarks: row.remarks || '', reviewedBy: row.reviewed_by, reviewedAt: row.reviewed_at, submittedAt: row.submitted_at instanceof Date ? row.submitted_at.toISOString() : row.submitted_at, revision: row.revision, approvalId: row.id };
  }
  async function initial(scoped) {
    await ensure();
    const [[existing]] = await db.query('SELECT * FROM lesson_plan_approvals WHERE plan_key = ?', [scoped.key]);
    if (existing && (existing.status !== 'Draft' || existing.plan_json || existing.revision > 0)) return existing;
    // Preserve submissions saved before the approval workflow was introduced.
    const old = await storage.load(scoped.facultyId, scoped);
    if (existing) {
      if (old?.entries?.length) {
        const oldStatus = ['Approved', 'Rejected'].includes(old.hodStatus) ? old.hodStatus : 'Submitted';
        // A shadowed legacy submit route may have saved the plan after an empty
        // approval placeholder was created. Promote only that untouched placeholder.
        await db.query(`UPDATE lesson_plan_approvals SET status = ?, revision = 1, plan_json = ?, submitted_at = ?, dept_code = ?
          WHERE plan_key = ? AND status = 'Draft' AND revision = 0 AND plan_json IS NULL`, [oldStatus, JSON.stringify(old), new Date(old.submittedAt || Date.now()), scoped.dept_code, scoped.key]);
        const [[updated]] = await db.query('SELECT * FROM lesson_plan_approvals WHERE plan_key = ?', [scoped.key]);
        return updated;
      }
      return existing;
    }
    const status = old ? (['Approved', 'Rejected'].includes(old.hodStatus) ? old.hodStatus : 'Submitted') : 'Draft';
    await db.query(`INSERT IGNORE INTO lesson_plan_approvals (plan_key, faculty_id, dept_code, subject_code, academic_year, semester, section, session_type, status, revision, plan_json, submitted_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [scoped.key, scoped.facultyId, scoped.dept_code, scoped.subjectCode, scoped.academicYear, scoped.semester, scoped.section, scoped.sessionType, status, old ? 1 : 0, old ? JSON.stringify(old) : null, old ? new Date(old.submittedAt || Date.now()) : null]);
    const [[row]] = await db.query('SELECT * FROM lesson_plan_approvals WHERE plan_key = ?', [scoped.key]);
    return row;
  }
  async function department(hodId) {
    const [[hod]] = await db.query('SELECT dept_code FROM faculty WHERE UPPER(faculty_id) = ? AND is_hod = TRUE', [hodId]);
    if (!hod) throw fail('Your HOD department could not be verified.', 403);
    return hod.dept_code;
  }
  return {
    ensure,
    async notifications(facultyId) {
      await ensure();
      const [rows] = await db.query('SELECT id, decision, context_json, remarks, created_at, read_at FROM lesson_plan_notifications WHERE faculty_id = ? ORDER BY id DESC LIMIT 100', [facultyId]);
      const [[count]] = await db.query('SELECT COUNT(*) AS unread FROM lesson_plan_notifications WHERE faculty_id = ? AND read_at IS NULL', [facultyId]);
      return { notifications: rows.map(row => ({ id: row.id, decision: row.decision, context: parsed(row.context_json), remarks: row.remarks, createdAt: row.created_at, readAt: row.read_at })), unreadCount: Number(count.unread) };
    },
    async readNotification(facultyId, id) {
      if (!Number.isSafeInteger(Number(id)) || Number(id) < 1) throw fail('Select a valid notification.');
      await ensure();
      await db.query('UPDATE lesson_plan_notifications SET read_at = COALESCE(read_at, UTC_TIMESTAMP()) WHERE id = ? AND faculty_id = ?', [id, facultyId]);
    },
    async load(facultyId, input) { return present(await initial(await scope(facultyId, input))); },
    async assertEditable(facultyId, input) {
      const row = await initial(await scope(facultyId, input));
      if (locked(row.status)) throw fail(row.status === 'Approved' ? 'This lesson plan is approved and can only be viewed.' : 'This lesson plan is awaiting HOD review. You can correct and resubmit it after rejection.', 409);
    },
    async submit(facultyId, input) {
      const scoped = await scope(facultyId, input);
      const { entries, supplementaryRows = [] } = input;
      if (!Array.isArray(entries) || !entries.length || entries.length > 120 || Number(input.totalHours) !== entries.length || entries.some((row, index) => row.hourNo !== index + 1 || typeof row.plannedTopic !== 'string' || !row.plannedTopic.trim() || row.plannedTopic.length > 2000 || String(row.teachingMode || '').length > 120)) throw fail('Enter a complete lesson plan with sequential lectures matching the total hours.');
      if (!Array.isArray(supplementaryRows) || supplementaryRows.length > 5 || supplementaryRows.some(row => typeof row.rowId !== 'string' || typeof row.plannedTopic !== 'string' || row.plannedTopic.length > 2000 || !Number.isInteger(row.afterLecture) || row.afterLecture < 0 || row.afterLecture > entries.length || String(row.teachingMode || '').length > 120)) throw fail('Invalid supplementary lesson-plan rows.');
      const plan = { subjectCode: scoped.subjectCode, subjectName: scoped.subject_name, semester: scoped.semester, section: scoped.section, academicYear: scoped.academicYear, sessionType: scoped.sessionType, totalHours: entries.length, entries, supplementaryRows, fileName: String(input.fileName || '').slice(0, 255) };
      const json = JSON.stringify(plan);
      if (Buffer.byteLength(json) > 512000) throw fail('The lesson plan is too large.');
      await initial(scoped);
      const connection = await db.getConnection();
      try {
        await connection.beginTransaction();
        const [[row]] = await connection.query('SELECT * FROM lesson_plan_approvals WHERE plan_key = ? FOR UPDATE', [scoped.key]);
        if (locked(row.status)) throw fail('This plan is approved or awaiting HOD review and cannot be resubmitted.', 409);
        if (row.revision > 0 && Number(input.revision) !== row.revision) throw fail('This plan has a newer revision. Refresh before resubmitting corrections.', 409);
        await connection.query(`UPDATE lesson_plan_approvals SET plan_json = ?, status = 'Submitted', revision = revision + 1, remarks = '', reviewed_by = NULL, reviewed_at = NULL, submitted_at = UTC_TIMESTAMP() WHERE id = ?`, [json, row.id]);
        const [[saved]] = await connection.query('SELECT * FROM lesson_plan_approvals WHERE id = ?', [row.id]);
        await connection.commit();
        return present(saved);
      } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    },
    async list(hodId) {
      const dept = await department(hodId);
      await ensure();
      await storage.ensure();
      // Import prior submissions lazily, without altering their original storage.
      const [columns] = await db.query('SHOW COLUMNS FROM faculty_lesson_plans');
      if (columns.some(column => column.Field === 'entries_json')) {
        const [older] = await db.query(`SELECT faculty_id, subject_code, semester, section, academic_year, session_type FROM faculty_lesson_plans WHERE dept_code = ?`, [dept]);
        for (const old of older) {
          try { await initial(await scope(old.faculty_id, old)); } catch (error) { if (error.status !== 403) throw error; }
        }
      }
      const [rows] = await db.query(`SELECT a.id AS approvalId, a.faculty_id AS facultyId, COALESCE(fp.full_name, a.faculty_id) AS facultyName,
        a.subject_code AS subjectCode, a.academic_year AS academicYear, a.semester, a.section, a.session_type AS sessionType,
        a.revision, a.status AS hodStatus, a.remarks AS hodRemarks, a.submitted_at AS submittedAt,
        JSON_UNQUOTE(JSON_EXTRACT(a.plan_json, '$.subjectName')) AS subjectName, JSON_EXTRACT(a.plan_json, '$.totalHours') AS totalHours
        FROM lesson_plan_approvals a LEFT JOIN faculty_profiles fp ON CONVERT(fp.faculty_id USING utf8mb4) COLLATE utf8mb4_unicode_ci = CONVERT(a.faculty_id USING utf8mb4) COLLATE utf8mb4_unicode_ci
        WHERE a.dept_code = ? AND a.status <> 'Draft' ORDER BY a.submitted_at DESC, a.id DESC`, [dept]);
      return rows;
    },
    async detail(hodId, id) {
      const dept = await department(hodId);
      if (!Number.isSafeInteger(Number(id)) || Number(id) < 1) throw fail('Select a valid submission.');
      await ensure();
      const [[row]] = await db.query('SELECT * FROM lesson_plan_approvals WHERE id = ? AND dept_code = ?', [id, dept]);
      if (!row || !row.plan_json) throw fail('This lesson plan is outside your department or no longer available.', 403);
      return { ...present(row), facultyId: row.faculty_id };
    },
    async review(hodId, id, input) {
      const dept = await department(hodId);
      const revision = Number(input.revision);
      const remarks = typeof input.remarks === 'string' ? input.remarks.trim() : '';
      if (!Number.isSafeInteger(Number(id)) || Number(id) < 1 || !Number.isInteger(revision) || revision < 1 || !['Approved', 'Rejected', 'Revoked'].includes(input.decision) || !remarks || remarks.length > 2000) throw fail('Choose approve, reject or revoke and enter remarks (up to 2,000 characters).');
      await ensure();
      const connection = await db.getConnection();
      try {
        await connection.beginTransaction();
        const [[row]] = await connection.query('SELECT * FROM lesson_plan_approvals WHERE id = ? AND dept_code = ? FOR UPDATE', [id, dept]);
        if (!row) throw fail('This lesson plan is outside your department or no longer available.', 403);
        if (!(input.decision === 'Revoked' ? row.status === 'Approved' : ['Submitted', 'Pending'].includes(row.status)) || row.revision !== revision) throw fail('This submission has changed or was already reviewed. Refresh before reviewing.', 409);
        await connection.query('UPDATE lesson_plan_approvals SET status = ?, remarks = ?, reviewed_by = ?, reviewed_at = UTC_TIMESTAMP() WHERE id = ?', [input.decision, remarks, hodId, row.id]);
        const plan = parsed(row.plan_json);
        const context = { subjectCode: row.subject_code, subjectName: plan.subjectName, academicYear: row.academic_year, semester: row.semester, section: row.section, sessionType: row.session_type, revision: row.revision };
        await connection.query('INSERT INTO lesson_plan_notifications (faculty_id, approval_id, revision, decision, context_json, remarks) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE decision=VALUES(decision), context_json=VALUES(context_json), remarks=VALUES(remarks), read_at=NULL, created_at=CURRENT_TIMESTAMP', [row.faculty_id, row.id, row.revision, input.decision, JSON.stringify(context), remarks]);
        await connection.commit();
        return { ...present(row), hodStatus: input.decision, hodRemarks: remarks, reviewedBy: hodId };
      } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
    },
  };
}
module.exports = { createLessonPlanApprovals, locked };
