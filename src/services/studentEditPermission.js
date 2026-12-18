const STUDENT_PROFILE_EDIT_KEY = 'student_profile_edit_enabled';
const ensuredDbs = new WeakMap();

async function ensureStudentEditPermissionTables(db) {
  if (!db || typeof db.query !== 'function') return;
  const cached = ensuredDbs.get(db);
  if (cached) return cached;

  const promise = (async () => {
    await db.query(`
      CREATE TABLE IF NOT EXISTS erp_system_settings (
        setting_key VARCHAR(100) NOT NULL PRIMARY KEY,
        setting_value VARCHAR(255) NOT NULL DEFAULT '0',
        version INT NOT NULL DEFAULT 0,
        updated_by VARCHAR(100) DEFAULT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS student_edit_notice_reads (
        user_id INT NOT NULL,
        notice_version INT NOT NULL,
        read_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (user_id, notice_version)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  })().catch((err) => {
    ensuredDbs.delete(db);
    throw err;
  });

  ensuredDbs.set(db, promise);
  return promise;
}

function normalizeStatusRow(row) {
  if (!row) {
    return {
      enabled: false,
      version: 0,
      updatedBy: null,
      updatedAt: null,
    };
  }
  const enabled = row.setting_value === '1' || row.setting_value === 'true' || row.setting_value === 1;
  return {
    enabled,
    version: Number(row.version) || 0,
    updatedBy: row.updated_by || null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

async function getStudentProfileEditStatus(db, userId = null) {
  await ensureStudentEditPermissionTables(db);
  const result = await db.query(
    `SELECT setting_key, setting_value, version, updated_by, updated_at
     FROM erp_system_settings
     WHERE setting_key = ?
     LIMIT 1`,
    [STUDENT_PROFILE_EDIT_KEY],
  );
  const rows = Array.isArray(result) ? result[0] : [];
  const base = normalizeStatusRow(Array.isArray(rows) ? rows[0] : null);

  let noticeRead = false;
  if (userId && base.enabled && base.version > 0) {
    const readResult = await db.query(
      `SELECT 1 AS found
       FROM student_edit_notice_reads
       WHERE user_id = ? AND notice_version = ?
       LIMIT 1`,
      [userId, base.version],
    );
    const readRows = Array.isArray(readResult) ? readResult[0] : [];
    noticeRead = Array.isArray(readRows) && readRows.length > 0;
  }

  return {
    ...base,
    noticeRead,
  };
}

async function setStudentProfileEditStatus(db, enabled, updatedBy = 'admin') {
  await ensureStudentEditPermissionTables(db);
  const current = await getStudentProfileEditStatus(db);
  const nextEnabled = Boolean(enabled);
  const nextVersion = nextEnabled
    ? (current.enabled && current.version > 0 ? current.version : current.version + 1)
    : current.version;
  const actor = String(updatedBy || 'admin').trim() || 'admin';

  await db.query(
    `INSERT INTO erp_system_settings (setting_key, setting_value, version, updated_by, updated_at)
     VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON DUPLICATE KEY UPDATE
       setting_value = VALUES(setting_value),
       version = VALUES(version),
       updated_by = VALUES(updated_by),
       updated_at = CURRENT_TIMESTAMP`,
    [STUDENT_PROFILE_EDIT_KEY, nextEnabled ? '1' : '0', nextVersion, actor],
  );

  return getStudentProfileEditStatus(db);
}

async function markStudentEditNoticeRead(db, userId, requestedVersion = null) {
  await ensureStudentEditPermissionTables(db);
  const current = await getStudentProfileEditStatus(db);
  const version = Number(requestedVersion) > 0 ? Number(requestedVersion) : current.version;
  if (userId && version > 0) {
    await db.query(
      `INSERT IGNORE INTO student_edit_notice_reads (user_id, notice_version)
       VALUES (?, ?)`,
      [userId, version],
    );
  }
  return { success: true, version };
}

module.exports = {
  STUDENT_PROFILE_EDIT_KEY,
  ensureStudentEditPermissionTables,
  getStudentProfileEditStatus,
  setStudentProfileEditStatus,
  markStudentEditNoticeRead,
};
